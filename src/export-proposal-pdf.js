import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import {
  buildClientFileStem,
  buildProposalContractHtml,
  validateContractReadiness,
} from "./spec-utils.js";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const sessionIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{3,99}$/;

function validateSessionId(sessionId) {
  if (typeof sessionId !== "string" || !sessionIdPattern.test(sessionId)) {
    throw new Error("Indica un session_id valido (4-100 caracteres).");
  }
}

function createSupabaseClient() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Falta configurar SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function findLead(supabase, sessionId) {
  let result;
  try {
    result = await supabase
      .from("leads")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
  } catch {
    throw new Error("No se pudo consultar el lead.");
  }
  if (result.error) {
    throw new Error("No se pudo consultar el lead.");
  }
  if (!result.data) {
    throw new Error("No existe un lead para esa sesion.");
  }
  return result.data;
}

export async function exportProposalPdf(
  sessionId,
  {
    force = false,
    supabaseClient,
    browserType = chromium,
    outputDir = path.join(rootDir, "docs", "proposals"),
  } = {},
) {
  validateSessionId(sessionId);
  const supabase = supabaseClient ?? createSupabaseClient();
  const lead = await findLead(supabase, sessionId);
  const readiness = validateContractReadiness(lead);
  if (!readiness.ready && !force) {
    throw new Error(
      `Faltan campos para generar la propuesta: ${readiness.missingFields.join(", ")}`,
    );
  }

  const fileStem = buildClientFileStem(lead);
  const outputPath = path.join(outputDir, `${fileStem}_contrato.pdf`);
  const html = buildProposalContractHtml(lead, fileStem);
  await mkdir(outputDir, { recursive: true });

  let browser;
  try {
    browser = await browserType.launch();
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.pdf({
      path: outputPath,
      format: "A4",
      printBackground: true,
    });
  } catch {
    throw new Error("No se pudo renderizar el PDF en Chromium.");
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  return { fileStem, outputPath };
}

function parseArguments(args) {
  const force = args.includes("--force");
  const sessionIds = args.filter((argument) => argument !== "--force");
  if (
    sessionIds.length !== 1 ||
    args.filter((argument) => argument === "--force").length > 1
  ) {
    throw new Error(
      "Uso: node src/export-proposal-pdf.js <session_id> [--force]",
    );
  }
  validateSessionId(sessionIds[0]);
  return { sessionId: sessionIds[0], force };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { sessionId, force } = parseArguments(process.argv.slice(2));
    const { outputPath } = await exportProposalPdf(sessionId, { force });
    console.log(`Propuesta PDF exportada: ${path.relative(rootDir, outputPath)}`);
  } catch (error) {
    const knownMessages = new Set([
      "Indica un session_id valido (4-100 caracteres).",
      "Falta configurar SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.",
      "No se pudo consultar el lead.",
      "No existe un lead para esa sesion.",
      "No se pudo renderizar el PDF en Chromium.",
      "Uso: node src/export-proposal-pdf.js <session_id> [--force]",
    ]);
    console.error(
      `Error exportando propuesta PDF: ${
        knownMessages.has(error?.message) ||
        error?.message?.startsWith("Faltan campos para generar la propuesta:")
          ? error.message
          : "Fallo inesperado de Supabase o del sistema de archivos."
      }`,
    );
    process.exitCode = 1;
  }
}
