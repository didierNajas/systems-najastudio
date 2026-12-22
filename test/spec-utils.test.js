import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { inflateRawSync } from "node:zlib";
import {
  mkdtemp,
  readFile,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildClientFileStem,
  buildCopilotSpecMarkdown,
  buildProposalContractDocxBuffer,
  buildProposalContractHtml,
  buildProposalHtml,
  validateContractReadiness,
} from "../src/spec-utils.js";
import { exportProposalDocx } from "../src/export-proposal-docx.js";
import { exportProposalPdf } from "../src/export-proposal-pdf.js";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function readDocxDocumentXml(buffer) {
  const centralDirectorySignature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let entryOffset = buffer.indexOf(centralDirectorySignature);

  while (entryOffset !== -1) {
    const fileNameLength = buffer.readUInt16LE(entryOffset + 28);
    const extraLength = buffer.readUInt16LE(entryOffset + 30);
    const commentLength = buffer.readUInt16LE(entryOffset + 32);
    const fileName = buffer
      .subarray(entryOffset + 46, entryOffset + 46 + fileNameLength)
      .toString("utf8");
    if (fileName === "word/document.xml") {
      const localHeaderOffset = buffer.readUInt32LE(entryOffset + 42);
      const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataOffset =
        localHeaderOffset + 30 + localFileNameLength + localExtraLength;
      const compressedSize = buffer.readUInt32LE(entryOffset + 20);
      const compressedData = buffer.subarray(
        dataOffset,
        dataOffset + compressedSize,
      );
      return buffer.readUInt16LE(entryOffset + 10) === 0
        ? compressedData.toString("utf8")
        : inflateRawSync(compressedData).toString("utf8");
    }
    entryOffset = buffer.indexOf(
      centralDirectorySignature,
      entryOffset + 46 + fileNameLength + extraLength + commentLength,
    );
  }

  throw new Error("DOCX document XML not found");
}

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
    "## Prompt ejecutable para Copilot Fusion",
    "Actua como Copilot Fusion",
    "## Hallazgos visuales de las imagenes adjuntas",
    "## Arquitectura sugerida",
    "## Entidades y tablas propuestas",
    "## Endpoints iniciales",
    "## Criterios de aceptacion verificables",
    "## Dudas abiertas para confirmar con el cliente",
    "## Flujo de trabajo (Hito 1 Demo 50% -> Hito 2 Entrega Final 50%)",
    "Presentar el Hito 1",
    "Hito 2 Entrega Final 50%",
    "instagram",
    "Navegacion lateral",
    "Java Spring Boot",
    "Node.js",
    "PostgreSQL",
    "5000000 COP",
    "attachments_count:** 3",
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
  assert.doesNotMatch(markdown, /propiedad intelectual|confidencialidad/i);
});

test("buildClientFileStem uses Bogota date and deterministic normalized client identity", () => {
  const lead = {
    session_id: "session-123",
    nombre: "Camila Álvarez / Prueba",
  };
  const now = new Date("2026-12-22T04:30:00.000Z");
  const stem = buildClientFileStem(lead, now);
  const expectedCode = createHash("sha256")
    .update("session-123")
    .digest("hex")
    .slice(0, 4)
    .toUpperCase();

  assert.equal(stem, `2026-12-21_camila-alvarez-prueba_${expectedCode}`);
  assert.equal(buildClientFileStem(lead, now), stem);
  assert.notEqual(
    buildClientFileStem({ ...lead, session_id: "session-456" }, now),
    stem,
  );
  assert.match(
    buildClientFileStem({ id: "lead-id", nombre: "!!!" }, now),
    /^2026-12-21_cliente_[A-Z0-9]{4}$/,
  );
  assert.ok(
    buildClientFileStem(
      { session_id: "x", nombre: "a".repeat(40) },
      now,
    ).split("_")[1].length <= 28,
  );
});

test("validateContractReadiness rejects empty placeholders and missing brief details", () => {
  const incomplete = validateContractReadiness({
    nombre: "Por confirmar",
    contacto: "ana@example.com",
    proyecto: "No especificado",
    presupuesto_cop: null,
    project_brief: {
      resumen: " ",
      modulos: ["Por confirmar", ""],
      flujos_clave: [],
      plan_demo_50_porciento: "No especificado",
    },
  });
  assert.deepEqual(incomplete, {
    ready: false,
    missingFields: [
      "nombre",
      "proyecto",
      "presupuesto_cop",
      "project_brief.resumen",
      "project_brief.modulos",
      "project_brief.flujos_clave",
      "project_brief.plan_demo_50_porciento",
    ],
  });

  assert.deepEqual(
    validateContractReadiness({
      nombre: "Ana",
      contacto: "ana@example.com",
      proyecto: "Panel de ventas",
      presupuesto_cop: "5000000 COP",
      project_brief: {
        resumen: "Gestionar ventas",
        modulos: ["Dashboard"],
        flujos_clave: ["Registrar venta"],
        plan_demo_50_porciento: "Implementar y presentar la demo funcional.",
      },
    }),
    { ready: true, missingFields: [] },
  );
});

test("DOCX proposal is a branded editable ZIP with client, scope, and external-cost details", async () => {
  const lead = {
    session_id: "docx-session-123",
    nombre: "Ana Gómez",
    contacto: "ana@example.com",
    proyecto: "Panel de ventas",
    presupuesto_cop: "5000000 COP",
    project_brief: {
      resumen: "Centralizar el proceso comercial",
      inversion_desarrollo_cop: "$3.200.000 COP",
      modulos: ["Dashboard", "Ventas"],
      flujos_clave: ["Registrar y consultar una venta"],
      hallazgos_visuales: ["Navegación lateral observada"],
      servicios_externos: {
        incluidos: ["Dominio"],
        por_cuenta_cliente: ["Hosting / servidor en la nube", "Consumo de APIs"],
        costo_externo_estimado_cop: "$250.000 COP",
        total_con_externos_cop: "$3.450.000 COP",
      },
    },
  };
  const fileStem = "2026-12-21_ana-gomez_1234";
  const buffer = await buildProposalContractDocxBuffer(lead, fileStem);

  assert.ok(Buffer.isBuffer(buffer));
  assert.equal(buffer.subarray(0, 2).toString("ascii"), "PK");
  const xml = readDocxDocumentXml(buffer);
  for (const text of [
    "NS&gt;",
    "NAJAS SYSTEMS STUDIO",
    "0B0C08",
    "D4A24C",
    "F5EEDB",
    "Ana Gómez",
    "ana@example.com",
    "Bogotá, Colombia",
    "Fecha en Bogotá:",
    fileStem,
    "Objeto y Alcance Personalizado",
    "Centralizar el proceso comercial",
    "Navegación lateral observada",
    "Inversión y Esquema de Pago",
    "$3.200.000 COP",
    "Dominio",
    "Hosting / servidor en la nube",
    "Consumo de APIs",
    "$250.000 COP",
    "$3.450.000 COP",
    "Propiedad Intelectual",
    "Confidencialidad",
    "30 días calendario",
    "Firmas de Aceptación",
  ]) {
    assert.ok(xml.includes(text), `DOCX XML should include ${text}`);
  }
});

test("DOCX export blocks an incomplete contract unless force is set", async () => {
  const sessionId = "docx-session-incomplete";
  const tempRoot = await mkdtemp(
    path.join(tmpdir(), `najas-docx-blocked-${process.pid}-${Date.now()}-`),
  );
  const outputDir = path.join(tempRoot, "proposals");
  const supabaseClient = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        async maybeSingle() {
          return {
            data: {
              session_id: sessionId,
              nombre: "",
              contacto: "ana@example.com",
              proyecto: "Panel",
              presupuesto_cop: "5000000 COP",
              project_brief: {},
            },
            error: null,
          };
        },
      };
    },
  };

  try {
    await assert.rejects(
      exportProposalDocx(sessionId, { supabaseClient, outputDir }),
      /Faltan campos para generar el contrato/,
    );
    assert.equal(existsSync(outputDir), false);

    const { outputPath } = await exportProposalDocx(sessionId, {
      force: true,
      supabaseClient,
      outputDir,
    });
    const buffer = await readFile(outputPath);
    assert.equal(buffer.subarray(0, 2).toString("ascii"), "PK");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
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

test("buildProposalContractHtml includes traceability, contract terms, signatures, and escaped data", () => {
  const html = buildProposalContractHtml(
    {
      nombre: 'Ana <img src=x onerror="alert(1)">',
      contacto: "ana@example.com<script>alert(1)</script>",
      proyecto: "Panel de ventas",
      presupuesto_cop: "5000000 COP",
      project_brief: {
        resumen: "Gestionar ventas <script>alert(1)</script>",
        modulos: ["Dashboard"],
        flujos_clave: ["Registrar una venta"],
      },
    },
    "2026-12-21_ana_8F2A",
  );

  for (const requiredContent of [
    "Contrato de Prestación de Servicios de Desarrollo de Software y Propuesta Formal",
    "2026-12-21_ana_8F2A",
    "Bogotá, Colombia",
    'fill="#D4A24C"',
    'fill="#F5EEDB"',
    "#000000",
    "Hito 1",
    "Hito 2",
    "50%",
    "transferencia bancaria",
    "Nequi",
    "Daviplata",
    "Bre-B",
    "PSE",
    "dominio, hosting, servidores",
    "consumo de APIs",
    "Propiedad intelectual",
    "pago total",
    "Confidencialidad",
    "30 días calendario",
    "Firmas",
    "Dashboard",
    "Registrar una venta",
  ]) {
    assert.ok(html.includes(requiredContent), `contract should include ${requiredContent}`);
  }
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<img\b|<script\b/i);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
});

test("spec exporter writes the session Markdown and updates the lead", async (t) => {
  const sessionId = `test-spec-${process.pid}-${Date.now()}`;
  const lead = {
    id: "lead-test-id",
    session_id: sessionId,
    nombre: "Ana de prueba",
    proyecto: "Panel de ventas",
    created_at: "2026-01-01T00:00:00Z",
  };
  const fileStem = buildClientFileStem(lead);
  const outputPath = path.join(
    rootDir,
    "docs",
    "specs",
    `${fileStem}_spec.md`,
  );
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

test("proposal PDF CLI rejects an incomplete lead without creating a PDF", async (t) => {
  const sessionId = `test-pdf-${process.pid}-${Date.now()}`;
  const lead = {
    id: `lead-${sessionId}`,
    session_id: sessionId,
    nombre: "Ana",
    contacto: "ana@example.com",
    proyecto: "Panel de ventas",
    presupuesto_cop: "5000000 COP",
    project_brief: {
      resumen: "Panel para gestionar ventas",
      modulos: [],
      flujos_clave: [],
    },
  };
  const outputPath = path.join(
    rootDir,
    "docs",
    "proposals",
    `${buildClientFileStem(lead)}_contrato.pdf`,
  );
  const supabaseServer = createServer((request, response) => {
    if (request.method === "GET" && request.url.startsWith("/rest/v1/leads")) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(lead));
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
  });

  const child = spawn(
    process.execPath,
    ["src/export-proposal-pdf.js", sessionId],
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

  assert.equal(exitCode, 1, output);
  assert.match(output, /project_brief\.modulos/);
  assert.match(output, /project_brief\.flujos_clave/);
  await assert.rejects(readFile(outputPath), { code: "ENOENT" });
  assert.doesNotMatch(output, /test-only-service-role-key/);
});

test("exportProposalPdf can force rendering and writes the traced contract path", async (t) => {
  const lead = {
    session_id: `forced-pdf-${process.pid}-${Date.now()}`,
    nombre: "Ana",
  };
  const outputDir = await mkdtemp(path.join(tmpdir(), "najas-proposal-test-"));
  let html;
  let browserClosed = false;
  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    order() {
      return this;
    },
    limit() {
      return this;
    },
    async maybeSingle() {
      return { data: lead, error: null };
    },
  };
  const supabaseClient = { from: () => query };
  const browserType = {
    async launch() {
      return {
        async newPage() {
          return {
            async setContent(value) {
              html = value;
            },
            async pdf({ path: pdfPath }) {
              await writeFile(pdfPath, Buffer.from("%PDF-test"));
            },
          };
        },
        async close() {
          browserClosed = true;
        },
      };
    },
  };
  t.after(async () => rm(outputDir, { recursive: true, force: true }));

  const { fileStem, outputPath } = await exportProposalPdf(lead.session_id, {
    force: true,
    supabaseClient,
    browserType,
    outputDir,
  });

  assert.equal(path.basename(outputPath), `${fileStem}_contrato.pdf`);
  assert.match(html, /Contrato de Prestación de Servicios de Desarrollo de Software y Propuesta Formal/);
  assert.equal(await readFile(outputPath, "utf8"), "%PDF-test");
  assert.equal(browserClosed, true);
});
