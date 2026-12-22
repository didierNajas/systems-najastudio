import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  buildClientFileStem,
  buildProposalContractDocxBuffer,
  validateContractReadiness,
} from "./spec-utils.js";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const sessionIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{3,99}$/;

function validateSessionId(sessionId) {
  if (typeof sessionId !== "string" || !sessionIdPattern.test(sessionId)) {
    throw new Error("Indica un session_id válido (4-100 caracteres).");
  }
}

function createSupabaseClient() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !/^https?:\/\//i.test(supabaseUrl) || !serviceRoleKey) {
    throw new Error(
      "Falta configurar SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function findLead(supabase, sessionId) {
  const { data, error } = await supabase
    .from("leads")
    .select("*")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error("No se pudo consultar el lead.");
  }
  if (!data) {
    throw new Error("No existe un lead para esa sesión.");
  }
  return data;
}

export async function exportProposalDocx(
  sessionId,
  {
    force = false,
    supabaseClient,
    outputDir = path.join(rootDir, "docs", "proposals"),
  } = {},
) {
  validateSessionId(sessionId);
  const supabase = supabaseClient ?? createSupabaseClient();
  const lead = await findLead(supabase, sessionId);
  const readiness = validateContractReadiness(lead);
  if (!readiness.ready && !force) {
    throw new Error(
      `Faltan campos para generar el contrato: ${readiness.missingFields.join(", ")}`,
    );
  }

  const fileStem = buildClientFileStem(lead);
  const outputPath = path.join(outputDir, `${fileStem}_contrato.docx`);
  const buffer = await buildProposalContractDocxBuffer(lead, fileStem);
  await mkdir(outputDir, { recursive: true });
  await writeFile(outputPath, buffer);
  return { fileStem, outputPath };
}

function parseArguments(args) {
  const forceCount = args.filter((argument) => argument === "--force").length;
  const sessionIds = args.filter((argument) => argument !== "--force");
  if (sessionIds.length !== 1 || forceCount > 1) {
    throw new Error(
      "Uso: npm run proposal:docx -- <session_id> [--force]",
    );
  }
  validateSessionId(sessionIds[0]);
  return { sessionId: sessionIds[0], force: forceCount === 1 };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const { sessionId, force } = parseArguments(process.argv.slice(2));
    const { outputPath } = await exportProposalDocx(sessionId, { force });
    console.log(
      `Contrato DOCX exportado: ${path.relative(rootDir, outputPath)}`,
    );
  } catch (error) {
    const message = String(error?.message ?? "");
    const expected =
      message.startsWith("Indica un session_id válido") ||
      message.startsWith("Falta configurar SUPABASE_URL") ||
      message === "No se pudo consultar el lead." ||
      message === "No existe un lead para esa sesión." ||
      message.startsWith("Faltan campos para generar el contrato:") ||
      message.startsWith("Uso: npm run proposal:docx");
    console.error(
      `Error exportando contrato DOCX: ${
        expected ? message : "No se pudo escribir o generar el documento."
      }`,
    );
    process.exitCode = 1;
  }
}
