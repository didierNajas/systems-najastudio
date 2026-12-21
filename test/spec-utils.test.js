import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, rm, rmdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildCopilotSpecMarkdown } from "../src/spec-utils.js";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

test("buildCopilotSpecMarkdown includes every Copilot Fusion section", () => {
  const markdown = buildCopilotSpecMarkdown(
    {
      session_id: "web-session-1234",
      nombre: "Ana",
      contacto: "ana@example.com",
      proyecto: "Panel de ventas",
      presupuesto_cop: "5000000 COP",
      utm_source: "instagram",
      utm_medium: "social",
      utm_campaign: "lanzamiento",
      project_brief: {
        visual_findings: ["Navegacion lateral", "Tarjetas KPI"],
        features: ["Filtros por fecha"],
      },
    },
    [
      { role: "user", content: "Necesito gestionar mis ventas" },
      { role: "assistant", content: "Revisaremos el alcance." },
    ],
  );

  for (const section of [
    "# Especificacion de proyecto",
    "## Resumen del cliente y atribucion UTM",
    "## Alcance y exclusiones comerciales",
    "## Hallazgos visuales de las imagenes adjuntas",
    "## Arquitectura sugerida",
    "## Entidades y tablas propuestas",
    "## Endpoints iniciales",
    "## Criterios de aceptacion verificables",
    "## Dudas abiertas para confirmar con el cliente",
    "## Prompt para Copilot Agent",
    "instagram",
    "Navegacion lateral",
    "Java Spring Boot",
    "Node.js",
    "5000000 COP",
  ]) {
    assert.ok(markdown.includes(section), `SPEC should include ${section}`);
  }
});

test("buildCopilotSpecMarkdown uses placeholders and contains untrusted line breaks", () => {
  const markdown = buildCopilotSpecMarkdown(
    { nombre: "Ana\n# Titulo inyectado" },
    [
      { role: "user", content: "Hola\n## Seccion inyectada" },
      {
        role: "assistant",
        content: "Respuesta visible.\nPROJECT_BRIEF: {\"visual\":\"privado\"}",
      },
    ],
  );

  assert.match(markdown, /Por confirmar/);
  assert.doesNotMatch(markdown, /^# Titulo inyectado$/m);
  assert.doesNotMatch(markdown, /^## Seccion inyectada$/m);
  assert.doesNotMatch(markdown, /PROJECT_BRIEF:/);
  assert.doesNotMatch(markdown, /privado/);
});

test("spec exporter writes the session Markdown and updates the lead", async (t) => {
  const sessionId = `test-spec-${process.pid}-${Date.now()}`;
  const outputPath = path.join(rootDir, "docs", "specs", `${sessionId}.md`);
  const lead = {
    id: "lead-test-id",
    session_id: sessionId,
    nombre: "Ana",
    proyecto: "Panel de ventas",
    created_at: "2026-01-01T00:00:00Z",
  };
  let updatedLead;
  const supabaseServer = createServer(async (request, response) => {
    const requestUrl = new URL(request.url, "http://localhost");
    if (
      request.method === "GET" &&
      requestUrl.pathname === "/rest/v1/leads"
    ) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(lead));
      return;
    }
    if (
      request.method === "GET" &&
      requestUrl.pathname === "/rest/v1/chat_messages"
    ) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify([{ role: "user", content: "Panel de ventas" }]));
      return;
    }
    if (
      request.method === "PATCH" &&
      requestUrl.pathname === "/rest/v1/leads"
    ) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      updatedLead = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(404);
    response.end();
  });

  await new Promise((resolve) => supabaseServer.listen(0, "127.0.0.1", resolve));
  const { port } = supabaseServer.address();
  t.after(async () => {
    await new Promise((resolve) => supabaseServer.close(resolve));
    await rm(outputPath, { force: true });
    await rmdir(path.dirname(outputPath)).catch(() => {});
  });

  const child = spawn(
    process.execPath,
    ["src/export-copilot-spec.js", sessionId],
    {
      cwd: rootDir,
      env: {
        ...process.env,
        SUPABASE_URL: `http://127.0.0.1:${port}`,
        SUPABASE_SERVICE_ROLE_KEY: "test-only-service-role-key",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });

  assert.equal(exitCode, 0, output);
  const markdown = await readFile(outputPath, "utf8");
  assert.match(markdown, /Panel de ventas/);
  assert.equal(updatedLead.spec_markdown, markdown);
  assert.doesNotMatch(output, /test-only-service-role-key/);
});
