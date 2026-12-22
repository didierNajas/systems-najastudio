import { access, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { buildProposalHtml } from "./spec-utils.js";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const sessionIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{3,99}$/;

function getSessionId(value) {
  if (typeof value !== "string" || !sessionIdPattern.test(value)) {
    throw new Error("Indica un session_id valido (4-100 caracteres).");
  }
  return value;
}

function decodeSpecValue(value) {
  const decoded = value
    .trim()
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, "$1");
  try {
    return JSON.parse(decoded);
  } catch {
    return decoded;
  }
}

function readLeadField(markdown, label) {
  const match = markdown.match(
    new RegExp(`^- \\*\\*${label}:\\*\\* (.*)$`, "m"),
  );
  return match ? decodeSpecValue(match[1]) : undefined;
}

function readBriefField(markdown, label) {
  const match = markdown.match(
    new RegExp(
      `^### ${label}\\r?\\n\\r?\\n([\\s\\S]*?)(?=\\r?\\n\\r?\\n### |\\r?\\n\\r?\\n## |$)`,
      "m",
    ),
  );
  return match ? decodeSpecValue(match[1]) : undefined;
}

function leadFromSpec(markdown, sessionId) {
  return {
    session_id: sessionId,
    nombre: readLeadField(markdown, "Nombre"),
    contacto: readLeadField(markdown, "Contacto"),
    proyecto: readLeadField(markdown, "Proyecto"),
    presupuesto_cop: readLeadField(markdown, "Presupuesto indicado \\(COP\\)"),
    project_brief: {
      resumen: readBriefField(markdown, "Resumen"),
      modulos: readBriefField(markdown, "Modulos"),
      flujos_clave: readBriefField(markdown, "Flujos clave"),
      integraciones: readBriefField(markdown, "Integraciones"),
      criterios_aceptacion: readBriefField(markdown, "Criterios de aceptacion"),
    },
  };
}

async function findLocalSpec(sessionId) {
  const specPath = path.join(rootDir, "docs", "specs", `${sessionId}.md`);
  try {
    await access(specPath);
    return leadFromSpec(await readFile(specPath, "utf8"), sessionId);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return null;
    }
    throw new Error("No se pudo leer la especificacion local.");
  }
}

async function findSupabaseLead(sessionId) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "No hay una especificacion local ni esta configurado el acceso a Supabase.",
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  const { data, error } = await supabase
    .from("leads")
    .select(
      "session_id, nombre, contacto, proyecto, presupuesto_cop, project_brief",
    )
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error("No se pudo consultar el lead en Supabase.");
  }
  if (!data) {
    throw new Error("No existe un lead para esa sesion.");
  }
  return data;
}

async function exportProposal(sessionId) {
  const lead = (await findLocalSpec(sessionId)) ??
    (await findSupabaseLead(sessionId));
  const html = buildProposalHtml(lead);
  const outputPath = path.join(
    rootDir,
    "docs",
    "proposals",
    `propuesta-${sessionId}.pdf`,
  );
  await mkdir(path.dirname(outputPath), { recursive: true });

  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.setContent(html);
    await page.pdf({
      path: outputPath,
      format: "A4",
      printBackground: true,
    });
  } catch {
    throw new Error("No se pudo renderizar o guardar la propuesta PDF.");
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  console.log(`Propuesta PDF exportada: docs/proposals/propuesta-${sessionId}.pdf`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await exportProposal(getSessionId(process.argv[2]));
  } catch (error) {
    const knownMessages = new Set([
      "Indica un session_id valido (4-100 caracteres).",
      "No se pudo leer la especificacion local.",
      "No hay una especificacion local ni esta configurado el acceso a Supabase.",
      "No se pudo consultar el lead en Supabase.",
      "No existe un lead para esa sesion.",
      "No se pudo renderizar o guardar la propuesta PDF.",
    ]);
    console.error(
      `Error exportando propuesta: ${
        knownMessages.has(error?.message)
          ? error.message
          : "Fallo inesperado del sistema."
      }`,
    );
    process.exitCode = 1;
  }
}
