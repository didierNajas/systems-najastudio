import fs from "node:fs";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import {
  buildClientFileStem,
  buildCopilotSpecMarkdown,
  buildProposalContractDocxBuffer,
  validateContractReadiness,
} from "./spec-utils.js";
import {
  extractLeadData,
  extractProjectBrief,
  findBestFaq,
} from "./chat-utils.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function readConfigFile(filename) {
  const moduleConfigPath = path.join(rootDir, "config", filename);
  const configPath = fs.existsSync(moduleConfigPath)
    ? moduleConfigPath
    : path.join(process.cwd(), "config", filename);
  return fs.readFileSync(configPath, "utf8");
}

const requiredEnv = [
  "LOCAL_AI_URL",
  "LOCAL_AI_API_KEY",
  "LOCAL_AI_MODEL",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

const missingEnvironmentVariables = requiredEnv.filter(
  (key) => !process.env[key]?.trim(),
);

if (missingEnvironmentVariables.length > 0) {
  console.error(
    `Variables de entorno obligatorias faltantes: ${missingEnvironmentVariables.join(", ")}`,
  );
}

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const LOCAL_AI_URL = process.env.LOCAL_AI_URL?.trim() || "";
const LOCAL_AI_API_KEY = process.env.LOCAL_AI_API_KEY?.trim() || "";
const LOCAL_AI_MODEL = process.env.LOCAL_AI_MODEL?.trim() || "";
const VISION_AI_MODEL =
  process.env.VISION_AI_MODEL?.trim() || LOCAL_AI_MODEL;
const LOCAL_AI_TIMEOUT_MS = Number(process.env.LOCAL_AI_TIMEOUT_MS || 30000);
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_IMAGE_COUNT = 2;

const missingConfigFiles = [];
let systemPrompt = "";
let faqItems = [];

try {
  systemPrompt = readConfigFile("system-prompt.md").trim();
} catch {
  missingConfigFiles.push("system-prompt.md");
}

try {
  faqItems = JSON.parse(readConfigFile("faq.json"));
} catch {
  missingConfigFiles.push("faq.json");
}

if (missingConfigFiles.length > 0) {
  console.error(
    `Archivos de configuración faltantes o inválidos: ${missingConfigFiles.join(", ")}`,
  );
}

const configurationIncomplete =
  missingEnvironmentVariables.length > 0 || missingConfigFiles.length > 0;
let supabaseClient;

function getSupabaseClient() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (
    !supabaseUrl ||
    !/^https?:\/\//i.test(supabaseUrl) ||
    !serviceRoleKey
  ) {
    return null;
  }

  if (!supabaseClient) {
    try {
      supabaseClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    } catch {
      return null;
    }
  }

  return supabaseClient;
}

const chatImageSchema = z
  .object({
    mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
    dataUrl: z.string().min(1),
  })
  .superRefine(({ mimeType, dataUrl }, context) => {
    const match =
      /^data:(image\/(?:png|jpeg|webp));base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/.exec(
        dataUrl,
      );
    if (!match || !match[2] || match[1] !== mimeType) {
      context.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "Formato de imagen invalido",
      });
      return;
    }

    const base64 = match[2];
    const padding = base64.endsWith("==")
      ? 2
      : base64.endsWith("=")
        ? 1
        : 0;
    const decodedSize = (base64.length * 3) / 4 - padding;
    if (decodedSize > MAX_IMAGE_BYTES) {
      context.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "La imagen supera el tamano maximo",
      });
    }
  });

const chatRequestSchema = z.object({
  sessionId: z.string().trim().min(4).max(100),
  message: z.string().trim().min(1).max(1000),
  images: z.array(chatImageSchema).max(MAX_IMAGE_COUNT).optional(),
  attribution: z
    .object({
      utm_source: z.string().trim().min(1).max(100).optional(),
      utm_medium: z.string().trim().min(1).max(100).optional(),
      utm_campaign: z.string().trim().min(1).max(100).optional(),
      utmSource: z.string().trim().min(1).max(100).optional(),
      utmMedium: z.string().trim().min(1).max(100).optional(),
      utmCampaign: z.string().trim().min(1).max(100).optional(),
    })
    .transform(
      ({
        utm_source,
        utm_medium,
        utm_campaign,
        utmSource,
        utmMedium,
        utmCampaign,
      }) => ({
        utm_source: utm_source ?? utmSource,
        utm_medium: utm_medium ?? utmMedium,
        utm_campaign: utm_campaign ?? utmCampaign,
      }),
    )
    .optional(),
});

async function saveMessage(
  supabase,
  { sessionId, role, content, source = null, latencyMs = null },
) {
  const { error } = await supabase.from("chat_messages").insert({
    session_id: sessionId,
    role,
    content,
    source,
    latency_ms: latencyMs,
  });
  if (error) {
    console.error("Error guardando en chat_messages:", error.code || "db_error");
  }
}

async function getPendingProjectBrief(supabase, sessionId) {
  const { data, error } = await supabase
    .from("chat_messages")
    .select("content")
    .eq("session_id", sessionId)
    .eq("role", "assistant")
    .like("content", "%PROJECT_BRIEF:%")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error(
      "Error buscando brief pendiente:",
      error.code || "db_error",
    );
    return null;
  }
  return data ? extractProjectBrief(data.content).brief : null;
}

async function getSessionAttachmentCount(supabase, sessionId) {
  const { data, error } = await supabase
    .from("chat_messages")
    .select("content")
    .eq("session_id", sessionId)
    .eq("role", "user")
    .like("content", "%[imagen adjunta:%");

  if (error) {
    console.error(
      "Error contando adjuntos del chat:",
      error.code || "db_error",
    );
    return null;
  }

  return (data || []).reduce((total, row) => {
    const match = row.content.match(/\n\[imagen adjunta: ([12])\]$/);
    return total + (match ? Number(match[1]) : 0);
  }, 0);
}

async function getLeadChatMessages(sessionId) {
  if (typeof sessionId !== "string" || !sessionId) {
    return [];
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return [];
  }

  try {
    const { data, error } = await supabase
      .from("chat_messages")
      .select("role, content")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error(
        "Error leyendo mensajes para especificacion:",
        error.code || "db_error",
      );
      return [];
    }
    return data || [];
  } catch (error) {
    console.error(
      "Error leyendo mensajes para especificacion:",
      error?.code || "db_error",
    );
    return [];
  }
}

const app = express();
app.set("trust proxy", 1);

const corsMiddleware = cors({ origin: true });
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin) {
    return corsMiddleware(req, res, next);
  }

  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    // Invalid Origin values are treated as external origins.
  }

  const requestHosts = [
    req.headers["x-forwarded-host"],
    req.headers.host,
  ]
    .filter(Boolean)
    .map((host) => host.trim().toLowerCase());
  if (
    !ALLOWED_ORIGINS.includes(origin) &&
    !requestHosts.includes(originHost)
  ) {
    return res.status(403).json({ error: "Origen no permitido" });
  }

  return corsMiddleware(req, res, next);
});

app.use(express.json({ limit: "5mb" }));
const modulePublicPath = path.join(rootDir, "public");
const publicPath = fs.existsSync(modulePublicPath)
  ? modulePublicPath
  : path.join(process.cwd(), "public");

app.get("/favicon.ico", (_req, res) => {
  res.sendStatus(204);
});

app.use(express.static(publicPath));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Demasiadas peticiones. Intenta de nuevo en un minuto." },
  validate: { forwardedHeader: false },
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/webhooks/lead-created", async (req, res) => {
  const expectedSecret = process.env.LEAD_WEBHOOK_SECRET;
  const suppliedSecret = req.get("x-webhook-secret");
  if (!expectedSecret || typeof suppliedSecret !== "string") {
    return res.status(401).json({ error: "No autorizado" });
  }

  const expectedBuffer = Buffer.from(expectedSecret);
  const suppliedBuffer = Buffer.from(suppliedSecret);
  if (
    expectedBuffer.length !== suppliedBuffer.length ||
    !timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    return res.status(401).json({ error: "No autorizado" });
  }

  const record = req.body?.record ?? req.body ?? {};
  const oldRecord = req.body?.old_record;
  const isComplete =
    record?.project_brief?.estado_levantamiento === "completo";
  const wasComplete =
    oldRecord?.project_brief?.estado_levantamiento === "completo";
  const readiness = validateContractReadiness(record);
  if (!isComplete || !readiness.ready) {
    return res.status(200).json({
      ok: true,
      skipped: true,
      reason: !isComplete
        ? "awaiting_client_confirmation"
        : "incomplete_brief",
    });
  }
  if (isComplete && wasComplete) {
    return res.status(200).json({
      ok: true,
      skipped: true,
      reason: "already_completed",
    });
  }

  const discordWebhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (
    !discordWebhookUrl?.startsWith(
      "https://discord.com/api/webhooks/",
    )
  ) {
    return res
      .status(503)
      .json({ error: "Notificaciones no configuradas" });
  }

  const statusFields = [];
  const fields = [
    ["Nombre", record?.nombre],
    ["Contacto", record?.contacto],
    ["Proyecto", record?.proyecto],
    ["Presupuesto COP", record?.presupuesto_cop],
    ["UTM source", record?.utm_source],
    ["UTM medium", record?.utm_medium],
    ["UTM campaign", record?.utm_campaign],
    ["Session ID", record?.session_id],
  ];
  const proposalCommand = record?.session_id
    ? `npm run proposal:docx -- ${record.session_id}`
    : "npm run proposal:docx -- <session_id>";
  statusFields.push([
    "Levantamiento",
    `Completo; listo para ${proposalCommand}`,
  ]);
  if (record?.session_id !== undefined && record.session_id !== null) {
    fields.push([
      "Comando de exportación",
      `node --env-file=.env src/export-copilot-spec.js ${record.session_id}`,
    ]);
  }
  if (record?.attachments_count !== undefined) {
    fields.push(["Attachments count", record.attachments_count]);
  }
  for (const [key, label] of [
    ["resumen", "Plan técnico - resumen"],
    ["tipo_servicio", "Plan técnico - tipo de servicio"],
    ["stack_sugerido", "Plan técnico - stack sugerido"],
    ["modulos", "Plan técnico - módulos"],
    ["hallazgos_visuales", "Plan técnico - hallazgos visuales"],
    ["dudas_abiertas", "Plan técnico - dudas abiertas"],
    ["servicios_externos", "Plan técnico - servicios externos"],
  ]) {
    const value = record?.project_brief?.[key];
    if (value !== undefined && value !== null) {
      fields.push([label, value]);
    }
  }
  const text = [
    "Nuevo prospecto",
    ...statusFields.map(
      ([label, value]) => `${label}: ${String(value).replace(/\s+/g, " ").trim()}`,
    ),
    ...fields.map(
      ([label, value]) =>
        `${label}: ${String(
          value === undefined || value === null
            ? "No especificado"
            : typeof value === "object"
              ? JSON.stringify(value)
              : value,
        )
          .replace(/\s+/g, " ")
          .trim()}`,
    ),
  ]
    .join("\n")
    .slice(0, 1900)
    .replace(/[\uD800-\uDBFF]$/, "\uFFFD");

  const messages = await getLeadChatMessages(record?.session_id);
  const specMarkdown = buildCopilotSpecMarkdown(record, messages);
  const fileStem = buildClientFileStem(record);
  let contractDocxBuffer;
  try {
    contractDocxBuffer = await buildProposalContractDocxBuffer(record, fileStem);
  } catch (error) {
    console.error(
      "Error generando contrato DOCX:",
      error?.name || "docx_error",
    );
    return res.status(500).json({ error: "Error generando contrato DOCX" });
  }
  const formData = new FormData();
  formData.append(
    "payload_json",
    JSON.stringify({
      content: text,
      allowed_mentions: { parse: [] },
    }),
  );
  formData.append(
    "files[0]",
    new Blob([specMarkdown], { type: "text/markdown; charset=utf-8" }),
    `${fileStem}_spec.md`,
  );
  formData.append(
    "files[1]",
    new Blob([contractDocxBuffer], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
    `${fileStem}_contrato.docx`,
  );

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const discordResponse = await fetch(discordWebhookUrl, {
      method: "POST",
      body: formData,
      signal: controller.signal,
    });

    if (!discordResponse.ok) {
      return res
        .status(502)
        .json({ error: "Error enviando notificacion" });
    }

    return res.json({ ok: true });
  } catch {
    return res.status(502).json({ error: "Error enviando notificacion" });
  } finally {
    clearTimeout(timeoutId);
  }
});

app.post("/api/chat", chatLimiter, async (req, res) => {
  if (configurationIncomplete) {
    return res.status(503).json({
      error: "Configuracion incompleta del servidor",
    });
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return res.status(503).json({
      error: "Configuracion incompleta del servidor",
    });
  }

  const startedAt = Date.now();
  const parsedBody = chatRequestSchema.safeParse(req.body);

  if (!parsedBody.success) {
    return res.status(400).json({
      error: "Solicitud invalida: se requiere sessionId (4-100 chars) y message (1-1000 chars).",
    });
  }

  const { sessionId, message, images, attribution } = parsedBody.data;
  const storedUserMessage = images?.length
    ? `${message}\n[imagen adjunta: ${images.length}]`
    : message;
  await saveMessage(supabase, {
    sessionId,
    role: "user",
    content: storedUserMessage,
  });

  const faqMatch = images?.length ? null : findBestFaq(message, faqItems);
  if (faqMatch) {
    const latencyMs = Date.now() - startedAt;
    await saveMessage(supabase, {
      sessionId,
      role: "assistant",
      content: faqMatch.answer,
      source: "faq",
      latencyMs,
    });
    return res.json({
      reply: faqMatch.answer,
      source: "faq",
      leadSaved: false,
    });
  }

  const { data: historyRows, error: historyError } = await supabase
    .from("chat_messages")
    .select("role, content")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(8);

  if (historyError) {
    console.error("Error leyendo historial:", historyError.code || "db_error");
  }

  const history = (historyRows || [])
    .reverse()
    .map((row) => ({
      role: row.role,
      content:
        row.role === "assistant"
          ? extractProjectBrief(row.content).cleanReply
          : row.content,
    }))
    .filter((row) => row.role !== "assistant" || row.content.trim());

  const currentUserMessage = images?.length
    ? {
        role: "user",
        content: [
          { type: "text", text: message },
          ...images.map(({ dataUrl }) => ({
            type: "image_url",
            image_url: { url: dataUrl },
          })),
        ],
      }
    : { role: "user", content: message };
  if (history.length > 0) {
    history[history.length - 1] = currentUserMessage;
  } else {
    history.push(currentUserMessage);
  }

  const messages = [
    { role: "system", content: systemPrompt },
    ...history,
  ];

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), LOCAL_AI_TIMEOUT_MS);

  try {
    const aiResponse = await fetch(LOCAL_AI_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${LOCAL_AI_API_KEY}`,
      },
      body: JSON.stringify({
        model: images?.length ? VISION_AI_MODEL : LOCAL_AI_MODEL,
        messages,
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!aiResponse.ok) {
      throw new Error(`HTTP ${aiResponse.status}`);
    }

    const aiData = await aiResponse.json();
    const rawReply = String(
      aiData?.choices?.[0]?.message?.content ??
        aiData?.response ??
        aiData?.output_text ??
        "",
    ).trim();

    if (!rawReply) {
      throw new Error("Respuesta vacia del modelo");
    }

    const {
      cleanReply: withoutBrief,
      brief,
    } = extractProjectBrief(rawReply);
    const {
      cleanReply,
      leadPayload,
      errors: leadErrors,
    } = extractLeadData(withoutBrief);
    for (const error of leadErrors) {
      console.error(error);
    }
    let leadSaved = false;
    let briefPending = false;
    let projectBrief = brief;

    if (leadPayload) {
      if (projectBrief === null) {
        projectBrief = await getPendingProjectBrief(supabase, sessionId);
      }
      const attachmentsCount = await getSessionAttachmentCount(
        supabase,
        sessionId,
      );
      const leadData = {
        session_id: sessionId,
        nombre: leadPayload.nombre,
        contacto: leadPayload.contacto,
        proyecto: leadPayload.proyecto,
        presupuesto_cop: leadPayload.presupuesto_cop,
        ...attribution,
        ...(projectBrief !== null ? { project_brief: projectBrief } : {}),
        ...(attachmentsCount !== null
          ? { attachments_count: attachmentsCount }
          : {}),
      };
      const { error: leadError } = await supabase.from("leads").upsert(
        leadData,
        { onConflict: "session_id,contacto_normalizado" },
      );

      if (leadError) {
        console.error("Error guardando lead:", leadError.code || "db_error");
        briefPending = projectBrief !== null;
      } else {
        leadSaved = projectBrief?.estado_levantamiento === "completo";
      }
    } else if (projectBrief !== null) {
      const { data: existingLead, error: existingLeadError } = await supabase
        .from("leads")
        .select("id, attachments_count")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingLeadError) {
        console.error(
          "Error buscando lead para guardar brief:",
          existingLeadError.code || "db_error",
        );
        briefPending = true;
      } else if (existingLead) {
        const attachmentsCount = await getSessionAttachmentCount(
          supabase,
          sessionId,
        );
        const update = {
          project_brief: projectBrief,
          ...(attachmentsCount !== null
            ? { attachments_count: attachmentsCount }
            : {}),
        };
        const { error: updateError } = await supabase
          .from("leads")
          .update(update)
          .eq("id", existingLead.id);
        if (updateError) {
          console.error(
            "Error guardando brief:",
            updateError.code || "db_error",
          );
          briefPending = true;
        } else {
          leadSaved = projectBrief.estado_levantamiento === "completo";
        }
      } else {
        briefPending = true;
      }
    }

    const replyText =
      cleanReply ||
      (leadPayload
        ? "Gracias por compartir tus datos. Sigamos afinando el alcance para preparar un resumen y confirmarlo contigo antes de la propuesta."
        : "Gracias por compartir la referencia. Cuéntame qué funcionalidad principal quieres incluir.");
    const latencyMs = Date.now() - startedAt;

    await saveMessage(supabase, {
      sessionId,
      role: "assistant",
      content: briefPending
        ? `${replyText}\nPROJECT_BRIEF: ${JSON.stringify(projectBrief)}`
        : replyText,
      source: "local_ai",
      latencyMs,
    });

    return res.json({
      reply: replyText,
      source: "local_ai",
      leadSaved,
    });
  } catch (err) {
    const errorName = err?.name || "error";
    const errorMessage = String(err?.message || "Error desconocido")
      .replaceAll(LOCAL_AI_API_KEY, "[REDACTED]")
      .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
      .replace(
        /(?:api[_-]?key|access[_-]?token|token|secret)\s*[:=]\s*["']?[^&\s"'`,;]+/gi,
        "[REDACTED_CREDENTIAL]",
      )
      .replace(/https?:\/\/\S+/gi, "[REDACTED_URL]")
      .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
      .replace(/\+?\d[\d\s().-]{5,}\d/g, "[REDACTED_PHONE]");
    console.error("Fallo llamada a IA local:", errorName, errorMessage);
    const fallbackReply =
      "En este momento estoy teniendo una demora técnica. Si quieres, compárteme tu nombre, WhatsApp o correo, tipo de proyecto y presupuesto aproximado en COP para enviarte la cotización formal.";
    const latencyMs = Date.now() - startedAt;

    await saveMessage(supabase, {
      sessionId,
      role: "assistant",
      content: fallbackReply,
      source: "fallback",
      latencyMs,
    });

    return res.json({
      reply: fallbackReply,
      source: "fallback",
      leadSaved: false,
    });
  } finally {
    clearTimeout(timeoutId);
  }
});

app.use((error, _req, res, next) => {
  if (error?.type === "entity.too.large") {
    return res.status(400).json({
      error: "Solicitud invalida: el tamano de las imagenes supera el limite.",
    });
  }
  return next(error);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  app.listen(PORT, () => {
    console.log(`Najas Systems Studio API escuchando en http://localhost:${PORT}`);
  });
}

export { app };

export default function handler(req, res) {
  return app(req, res);
}
