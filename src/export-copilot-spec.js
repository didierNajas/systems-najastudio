import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  buildClientFileStem,
  buildCopilotSpecMarkdown,
} from "./spec-utils.js";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function getSessionId(value) {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{3,99}$/.test(value)
  ) {
    throw new Error("Indica un session_id valido (4-100 caracteres).");
  }
  return value;
}

async function exportSpec(sessionId) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Falta configurar SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.");
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  const { data: lead, error: leadError } = await supabase
    .from("leads")
    .select("*")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (leadError) {
    throw new Error("No se pudo consultar el lead.");
  }
  if (!lead) {
    throw new Error("No existe un lead para esa sesion.");
  }

  const { data: messages, error: messagesError } = await supabase
    .from("chat_messages")
    .select("role, content")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  if (messagesError) {
    throw new Error("No se pudo consultar el historial del chat.");
  }

  const markdown = buildCopilotSpecMarkdown(lead, messages ?? []);
  const fileStem = buildClientFileStem(lead);
  const relativePath = path.join(
    "docs",
    "specs",
    `${fileStem}_spec.md`,
  );
  const outputPath = path.join(rootDir, relativePath);
  try {
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, markdown, "utf8");
  } catch {
    throw new Error("No se pudo escribir el archivo SPEC.");
  }

  const { error: updateError } = await supabase
    .from("leads")
    .update({ spec_markdown: markdown })
    .eq("id", lead.id);
  if (updateError) {
    throw new Error("No se pudo actualizar spec_markdown en el lead.");
  }

  console.log(`Especificacion exportada: ${relativePath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await exportSpec(getSessionId(process.argv[2]));
  } catch (error) {
    const knownMessages = new Set([
      "Indica un session_id valido (4-100 caracteres).",
      "Falta configurar SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.",
      "No se pudo consultar el lead.",
      "No existe un lead para esa sesion.",
      "No se pudo consultar el historial del chat.",
      "No se pudo escribir el archivo SPEC.",
      "No se pudo actualizar spec_markdown en el lead.",
    ]);
    console.error(
      `Error exportando SPEC: ${
        knownMessages.has(error?.message)
          ? error.message
          : "Fallo inesperado de Supabase o del sistema de archivos."
      }`,
    );
    process.exitCode = 1;
  }
}
