import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildUtmUrl,
  extractJsonPayload,
  inferAssetMetadata,
  selectAssetForChannel,
  SERVICE_PRICES,
  validatePostPayload,
} from "./campaign-utils.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const channels = ["instagram", "linkedin", "tiktok"];
const SERVICE_TIMEFRAMES = {
  landing: "1 a 2 semanas",
  "chat-ia": "1 a 3 semanas",
  "sistemas-apis": "3 a 8 semanas (según alcance)",
};
const defaultAssetsDir =
  "S:\\GoogleDrive\\Agencia_IA\\03_Publicidad_Visual\\Assets_Campanas";

function getConfig(env) {
  const required = ["LOCAL_AI_URL", "LOCAL_AI_API_KEY", "LOCAL_AI_MODEL"];
  for (const name of required) {
    if (!env[name]?.trim()) {
      throw new Error(`${name} es obligatoria para generar borradores.`);
    }
  }

  const timeoutMs = Number(env.LOCAL_AI_TIMEOUT_MS || 30000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("LOCAL_AI_TIMEOUT_MS debe ser un entero positivo.");
  }

  return {
    assetsDir: env.CAMPAIGN_ASSETS_DIR || defaultAssetsDir,
    landingUrl: env.PUBLIC_LANDING_URL || "http://localhost:3000",
    aiUrl: env.LOCAL_AI_URL.trim(),
    apiKey: env.LOCAL_AI_API_KEY.trim(),
    model: env.LOCAL_AI_MODEL.trim(),
    timeoutMs,
  };
}

function formatCampaignDate(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

async function scanAssets(assetsDir) {
  const files = await readdir(assetsDir, { withFileTypes: true });
  const assets = [];

  for (const file of files) {
    if (!file.isFile() || !/\.(?:png|jpe?g|webp|mp4)$/i.test(file.name)) {
      continue;
    }

    const metadata = inferAssetMetadata(file.name);
    if (!metadata) {
      console.error("Asset omitido: nombre de servicio no reconocido.");
      continue;
    }
    assets.push(metadata);
  }

  return assets;
}

function createUserPrompt({ channel, asset, utmUrl }) {
  const price = SERVICE_PRICES[asset.service];
  const formattedPrice = String(price).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const basePrice = `desde $${formattedPrice} COP`;
  return [
    "Genera exactamente un borrador de publicación para Najas Systems Studio.",
    `Canal: ${channel}`,
    `Servicio: ${asset.service}`,
    `Tarifa base autorizada en COP (entero): ${price}`,
    `URL de destino con UTM: ${utmUrl}`,
    "Responde únicamente con un objeto JSON que tenga estas claves:",
    '{"hook":"...","copy":"...","cta":"...","hashtags":["..."]}',
    "El código completará channel y utmUrl; no incluyas esos campos.",
    "Escribe en español natural de Colombia, con tono cercano, claro y profesional.",
    "Usa solo información comercial respaldada por el contexto del sistema.",
    "No inventes descuentos, promociones, precios, plazos ni características.",
    `En copy incluye literalmente la tarifa base exacta: ${basePrice}.`,
    `Incluye en copy el plazo estimado del servicio: ${SERVICE_TIMEFRAMES[asset.service]}.`,
    "Indica en copy que los costos externos de dominio, hosting y consumo de APIs van aparte.",
    "No uses exclamaciones promocionales ni frases como «¡Descubre!», «¡Hola TikTok!», «el más avanzado» o «cotización gratuita».",
    "Incluye en utmUrl exactamente la URL de destino entregada.",
  ].join("\n");
}

function readModelContent(responseText) {
  try {
    const result = JSON.parse(responseText);
    const content =
      result?.choices?.[0]?.message?.content ??
      result?.response ??
      result?.output_text;

    if (typeof content === "string") return content;
    if (content && typeof content === "object") return JSON.stringify(content);
    if (
      result &&
      typeof result === "object" &&
      ["hook", "copy", "cta", "hashtags"].every((key) => Object.hasOwn(result, key))
    ) {
      return responseText;
    }
    return "";
  } catch {
    return responseText;
  }
}

async function generatePayload({ config, systemPrompt, userPrompt, channel }) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), config.timeoutMs);
    let responseText;
    let response;

    try {
      response = await fetch(config.aiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          stream: false,
        }),
        signal: controller.signal,
      });
      responseText = await response.text();
    } catch (error) {
      const reason =
        error?.name === "AbortError" ? "tiempo de espera agotado" : "error de red";
      console.error(`IA local (${channel}): ${reason}; borrador descartado.`);
      return null;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      console.error(
        `IA local (${channel}): respuesta HTTP ${response.status}; borrador descartado.`,
      );
      return null;
    }

    const payload = extractJsonPayload(readModelContent(responseText));
    if (payload) return payload;
    if (attempt === 0) {
      console.error(`IA local (${channel}): respuesta sin JSON válido; se reintentará.`);
    }
  }

  console.error(
    `Borrador ${channel} descartado: respuesta sin JSON válido tras un reintento.`,
  );
  return null;
}

function renderMarkdown(campaign) {
  const lines = [
    `# Campaña semanal — ${campaign.date}`,
    "",
    "Todos los borradores requieren revisión humana antes de cualquier publicación.",
    "",
  ];

  for (const entry of campaign.entries) {
    lines.push(
      `## ${entry.channel} — ${entry.service}`,
      "",
      `- Estado: ${entry.status}`,
      `- Asset: ${entry.asset}`,
      `- Tarifa base: ${entry.expectedPrice} COP`,
      `- Hook: ${entry.hook}`,
      `- Copy: ${entry.copy}`,
      `- CTA: ${entry.cta}`,
      `- Hashtags: ${entry.hashtags.join(" ")}`,
      `- URL: ${entry.utmUrl}`,
      "",
    );
  }

  return `${lines.join("\n")}\n`;
}

async function saveCampaign(assetsDir, campaign) {
  const outputDir = path.join(assetsDir, "salidas");
  await mkdir(outputDir, { recursive: true });

  const json = `${JSON.stringify(campaign, null, 2)}\n`;
  const markdown = renderMarkdown(campaign);
  await writeFile(
    path.join(outputDir, `${campaign.date}_campana.json`),
    json,
    "utf8",
  );
  await writeFile(
    path.join(outputDir, `${campaign.date}_campana.md`),
    markdown,
    "utf8",
  );
  await writeFile(path.join(outputDir, "ultima-campana.json"), json, "utf8");
}

export async function buildCampaign(env = process.env) {
  const config = getConfig(env);
  let systemPrompt;
  try {
    systemPrompt = (
      await readFile(path.join(rootDir, "config", "system-prompt.md"), "utf8")
    ).trim();
  } catch {
    throw new Error("No se pudo leer config/system-prompt.md.");
  }

  let assets;
  try {
    assets = await scanAssets(config.assetsDir);
  } catch {
    throw new Error("No se pudo leer CAMPAIGN_ASSETS_DIR.");
  }

  const date = formatCampaignDate(new Date());
  const campaignSlug = `najas-systems-studio-${date}`;
  const entries = [];

  for (const channel of channels) {
    const asset = selectAssetForChannel(assets, channel);
    if (!asset) {
      console.error(`Sin asset válido para el canal ${channel}; se omite.`);
      continue;
    }

    const utmUrl = buildUtmUrl(config.landingUrl, channel, campaignSlug);
    const payload = await generatePayload({
      config,
      systemPrompt,
      userPrompt: createUserPrompt({ channel, asset, utmUrl }),
      channel,
    });
    if (!payload) continue;

    const modelPayload =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? payload
        : {};
    const result = validatePostPayload(
      { ...modelPayload, channel, utmUrl },
      asset.expectedPrice,
    );
    if (!result.success) {
      const hasPriceIssue = result.error.issues.some((issue) =>
        /monetary amount|service price/i.test(issue.message),
      );
      console.error(
        `Borrador ${channel} descartado: ${
          hasPriceIssue
            ? "tarifa no autorizada o no coincide"
            : `esquema inválido: ${result.fields.join(", ") || "sin campos identificables"}`
        }.`,
      );
      continue;
    }

    entries.push({
      ...result.data,
      asset: asset.filename,
      service: asset.service,
      expectedPrice: asset.expectedPrice,
      status: "pending_review",
    });
  }

  const campaign = {
    date,
    generatedAt: new Date().toISOString(),
    campaignSlug,
    entries,
  };

  try {
    await saveCampaign(config.assetsDir, campaign);
  } catch {
    throw new Error("No se pudieron guardar las salidas de campaña.");
  }

  console.log(
    `Campaña ${date} guardada para revisión humana: ${entries.length} borrador(es).`,
  );
  return campaign;
}

async function main() {
  try {
    await buildCampaign();
  } catch (error) {
    console.error(error.message || "No se pudo generar la campaña.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
