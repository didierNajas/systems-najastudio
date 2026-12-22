import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, rm, rmdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildCopilotSpecMarkdown,
  buildProposalHtml,
} from "../src/spec-utils.js";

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
      attachments_count: 3,
      project_brief: {
        resumen: "Panel central para el equipo comercial",
        tipo_servicio: "Aplicacion web",
        stack_sugerido: ["Node.js", "PostgreSQL"],
        arquitectura_despliegue: "Aplicacion web en nube",
        usuarios: ["Administrador", "Asesor"],
        modulos: ["Dashboard", "Ventas"],
        flujos_clave: ["Registrar una venta"],
        recomendaciones_dadas: ["Implementar roles de acceso"],
        hallazgos_visuales: ["Navegacion lateral", "Tarjetas KPI"],
        entidades_datos: ["Venta", "Usuario"],
        integraciones: ["Pasarela de pagos"],
        restricciones_no_funcionales: ["Carga menor a 2 segundos"],
        dudas_abiertas: ["¿Cuantos usuarios iniciales?"],
        criterios_aceptacion: ["El asesor puede registrar ventas"],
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
    "**Ficha del cliente y atribucion UTM**",
    "## Arquitectura y levantamiento tecnico",
    "### Resumen",
    "### Tipo de servicio",
    "### Stack sugerido",
    "### Arquitectura de despliegue",
    "### Usuarios",
    "### Modulos",
    "### Flujos clave",
    "### Recomendaciones dadas",
    "### Hallazgos visuales",
    "### Entidades de datos",
    "### Integraciones",
    "### Restricciones no funcionales",
    "### Dudas abiertas",
    "### Criterios de aceptacion",
    "## Historial resumido de la conversacion",
    "## Prompt para Copilot Agent",
    "Copilot Fusion / Agent",
    "## Alcance y exclusiones comerciales",
    "## Hallazgos visuales de las imagenes adjuntas",
    "## Arquitectura sugerida",
    "## Entidades y tablas propuestas",
    "## Endpoints iniciales",
    "## Criterios de aceptacion verificables",
    "## Dudas abiertas para confirmar con el cliente",
    "## Borrador de propuesta formal y contrato de servicios",
    "## Flujo de trabajo para el desarrollador (Hito 1 Demo 50% -> Hito 2 Cierre 50%)",
    "Presentar el Hito 1",
    "50% restante",
    "Bogota, Colombia",
    "instagram",
    "Navegacion lateral",
    "Java Spring Boot",
    "Node.js",
    "PostgreSQL",
    "5000000 COP",
    "attachments_count:** 3",
    "50% de anticipo",
    "50% contra entrega",
    "transferencia bancaria",
    "Nequi",
    "Daviplata",
    "Bre-B",
    "PSE",
    "propiedad intelectual",
    "pago final",
    "confidencialidad",
    "30 dias calendario",
    "hosting",
    "servidores en la nube",
    "consumo de APIs de IA",
    "criterios de aceptacion",
    "pruebas",
  ]) {
    assert.ok(markdown.includes(section), `SPEC should include ${section}`);
  }

  for (const value of [
    "Panel central para el equipo comercial",
    "Aplicacion web",
    "Aplicacion web en nube",
    "Administrador",
    "Asesor",
    "Dashboard",
    "Registrar una venta",
    "Implementar roles de acceso",
    "Venta",
    "Pasarela de pagos",
    "Carga menor a 2 segundos",
    "¿Cuantos usuarios iniciales?",
    "El asesor puede registrar ventas",
    "Necesito gestionar mis ventas",
  ]) {
    assert.ok(markdown.includes(value), `SPEC should include ${value}`);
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

test("buildProposalHtml creates a branded proposal and escapes client input", () => {
  const html = buildProposalHtml({
    nombre: 'Ana <img src=x onerror="alert(1)">',
    contacto: "ana@example.com<script>alert(1)</script>",
    proyecto: "Panel <b>de ventas</b>",
    presupuesto_cop: 5000000,
    project_brief: {
      resumen: "MVP para gestionar ventas <script>alert(1)</script>",
      modulos: ["Dashboard"],
      flujos_clave: ["Registrar una venta"],
      integraciones: ["Pasarela de pagos"],
      criterios_aceptacion: ["El cliente puede consultar ventas"],
    },
  });

  assert.match(html, /<svg[^>]*>[\s\S]*NS&gt;/);
  assert.match(html, /#000000/);
  assert.match(html, /#D4A24C/);
  assert.match(html, /50%/);
  assert.match(html, /dominio, hosting, servidores e infraestructura/);
  assert.match(html, /consumo de APIs/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /ana@example\.com&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /MVP para gestionar ventas &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<img\b|<script\b|<b>de ventas<\/b>/i);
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
