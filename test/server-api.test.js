import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildClientFileStem } from "../src/spec-utils.js";

const rootDir = fileURLToPath(new URL("../", import.meta.url));

async function listen(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}

async function getAvailablePort() {
  const server = createNetServer();
  const port = await listen(server);
  await close(server);
  return port;
}

async function close(server) {
  server.closeAllConnections?.();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return chunks.length > 0
    ? JSON.parse(Buffer.concat(chunks).toString("utf8"))
    : null;
}

function respondJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(value));
}

test("serverless default export is a function", async () => {
  const { default: defaultExport } = await import("../src/server.js");
  assert.equal(typeof defaultExport, "function");
});

test("lead-created webhook authenticates requests and notifies Discord", async (t) => {
  const { app } = await import("../src/server.js");
  const originalFetch = globalThis.fetch;
  const originalSecret = process.env.LEAD_WEBHOOK_SECRET;
  const originalDiscordUrl = process.env.DISCORD_WEBHOOK_URL;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const discordRequests = [];
  const supabaseRequests = [];
  let discordResponseOk = true;
  let messageQueryFails = false;
  let server;

  process.env.LEAD_WEBHOOK_SECRET = "test-webhook-secret";
  process.env.DISCORD_WEBHOOK_URL =
    "https://discord.com/api/webhooks/test-id/test-token";
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-service-role-key";
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith("https://supabase.test/")) {
      supabaseRequests.push({ url: String(input), options });
      if (messageQueryFails) {
        return new Response(JSON.stringify({ code: "test_query_failure" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify([
          { role: "user", content: "Necesito gestionar mis ventas" },
          { role: "assistant", content: "Definiremos el alcance." },
        ]),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Content-Range": "0-1/2",
          },
        },
      );
    }
    discordRequests.push({ url: String(input), options });
    return { ok: discordResponseOk, status: discordResponseOk ? 204 : 500 };
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const apiUrl = `http://127.0.0.1:${server.address().port}`;
  const makeReadyRecord = (overrides = {}) => {
    const baseRecord = {
      nombre: "Ana",
      contacto: "ana@example.com",
      proyecto: "Landing",
      presupuesto_cop: 1000000,
      utm_source: "instagram",
      utm_medium: "social",
      utm_campaign: "navidad",
      session_id: "session-123",
      attachments_count: 2,
      project_brief: {
        resumen: "Tienda de productos artesanales",
        estado_levantamiento: "completo",
        puntos_pendientes: [],
        tipo_servicio: "E-commerce",
        stack_sugerido: ["Node.js", "PostgreSQL"],
        modulos: ["Catálogo", "Pagos"],
        flujos_clave: ["Consultar el catálogo"],
        plan_demo_50_porciento: "Presentar el flujo de catálogo en una demo.",
        hallazgos_visuales: ["Diseño adaptable"],
        dudas_abiertas: ["¿Cuántos productos iniciales?"],
        servicios_externos: {
          incluidos: ["Dominio"],
          por_cuenta_cliente: ["Hosting / servidor en la nube", "Consumo de APIs"],
          costo_externo_estimado_cop: "250000 COP",
          total_con_externos_cop: "3250000 COP",
        },
      },
    };
    return {
      ...baseRecord,
      ...overrides,
      project_brief: {
        ...baseRecord.project_brief,
        ...overrides.project_brief,
      },
    };
  };
  const postWebhook = (body) =>
    originalFetch(`${apiUrl}/api/webhooks/lead-created`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "test-webhook-secret",
      },
      body: JSON.stringify(body),
    });

  t.after(async () => {
    globalThis.fetch = originalFetch;
    if (originalSecret === undefined) {
      delete process.env.LEAD_WEBHOOK_SECRET;
    } else {
      process.env.LEAD_WEBHOOK_SECRET = originalSecret;
    }
    if (originalDiscordUrl === undefined) {
      delete process.env.DISCORD_WEBHOOK_URL;
    } else {
      process.env.DISCORD_WEBHOOK_URL = originalDiscordUrl;
    }
    if (originalSupabaseUrl === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = originalSupabaseUrl;
    }
    if (originalSupabaseKey === undefined) {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    } else {
      process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupabaseKey;
    }
    await close(server);
  });

  delete process.env.LEAD_WEBHOOK_SECRET;
  const missingSecretResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record: { nombre: "Ana" } }),
    },
  );
  assert.equal(missingSecretResponse.status, 401);
  assert.deepEqual(await missingSecretResponse.json(), {
    error: "No autorizado",
  });

  process.env.LEAD_WEBHOOK_SECRET = "test-webhook-secret";
  const wrongSecretResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "wrong-secret",
      },
      body: JSON.stringify({ record: { nombre: "Ana" } }),
    },
  );
  assert.equal(wrongSecretResponse.status, 401);
  assert.deepEqual(await wrongSecretResponse.json(), {
    error: "No autorizado",
  });
  assert.equal(discordRequests.length, 0);

  const inProgressResponse = await postWebhook({
    type: "INSERT",
    record: makeReadyRecord({
      project_brief: {
        estado_levantamiento: "en_progreso",
        puntos_pendientes: ["Confirmar reglas de negocio"],
      },
    }),
  });
  assert.equal(inProgressResponse.status, 200);
  assert.deepEqual(await inProgressResponse.json(), {
    ok: true,
    skipped: true,
    reason: "awaiting_client_confirmation",
  });
  assert.equal(discordRequests.length, 0);

  const awaitingConfirmationResponse = await postWebhook({
    type: "UPDATE",
    record: makeReadyRecord({
      project_brief: {
        estado_levantamiento: "pendiente_confirmacion",
        puntos_pendientes: ["Confirmar resumen del proyecto"],
      },
    }),
    old_record: {
      project_brief: { estado_levantamiento: "en_progreso" },
    },
  });
  assert.equal(awaitingConfirmationResponse.status, 200);
  assert.deepEqual(await awaitingConfirmationResponse.json(), {
    ok: true,
    skipped: true,
    reason: "awaiting_client_confirmation",
  });
  assert.equal(discordRequests.length, 0);

  const incompleteCompleteResponse = await postWebhook({
    type: "UPDATE",
    record: makeReadyRecord({
      project_brief: {
        estado_levantamiento: "completo",
        flujos_clave: [],
        plan_demo_50_porciento: "",
      },
    }),
    old_record: {
      project_brief: { estado_levantamiento: "pendiente_confirmacion" },
    },
  });
  assert.equal(incompleteCompleteResponse.status, 200);
  assert.deepEqual(await incompleteCompleteResponse.json(), {
    ok: true,
    skipped: true,
    reason: "incomplete_brief",
  });
  assert.equal(discordRequests.length, 0);

  const successResponse = await postWebhook({
    type: "UPDATE",
    record: makeReadyRecord(),
    old_record: {
      project_brief: { estado_levantamiento: "pendiente_confirmacion" },
    },
  });
  assert.equal(successResponse.status, 200);
  assert.deepEqual(await successResponse.json(), { ok: true });
  assert.equal(discordRequests.length, 1);
  assert.equal(
    discordRequests[0].url,
    "https://discord.com/api/webhooks/test-id/test-token",
  );
  assert.equal(discordRequests[0].options.method, "POST");
  const discordForm = discordRequests[0].options.body;
  assert.ok(discordForm instanceof FormData);
  assert.equal(discordRequests[0].options.headers, undefined);
  assert.equal(supabaseRequests.length, 1);
  assert.match(supabaseRequests[0].url, /session_id=eq\.session-123/);
  const discordPayload = JSON.parse(discordForm.get("payload_json"));
  const specFile = discordForm.get("files[0]");
  const contractFile = discordForm.get("files[1]");
  assert.ok(specFile instanceof Blob);
  assert.ok(contractFile instanceof Blob);
  assert.equal(
    specFile.name,
    `${buildClientFileStem({ nombre: "Ana", session_id: "session-123" })}_spec.md`,
  );
  assert.equal(specFile.type, "text/markdown; charset=utf-8");
  assert.equal(
    contractFile.name,
    `${buildClientFileStem({ nombre: "Ana", session_id: "session-123" })}_contrato.docx`,
  );
  assert.equal(
    contractFile.type,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  assert.equal(
    Buffer.from(await contractFile.arrayBuffer()).subarray(0, 2).toString("ascii"),
    "PK",
  );
  const specMarkdown = await specFile.text();
  assert.match(specMarkdown, /Necesito gestionar mis ventas/);
  assert.match(
    discordPayload.content,
    /Levantamiento: Completo; listo para npm run proposal:docx -- session-123/,
  );
  assert.doesNotMatch(specMarkdown, /Borrador de propuesta formal y contrato/);
  assert.equal(discordPayload.allowed_mentions.parse.length, 0);
  assert.ok(discordPayload.content.length <= 1900);
  assert.doesNotMatch(
    discordPayload.content,
    /test-webhook-secret|test-token/,
  );
  for (const value of [
    "Ana",
    "ana@example.com",
    "Landing",
    "1000000",
    "instagram",
    "social",
    "navidad",
    "session-123",
    "Attachments count: 2",
    "Plan técnico - resumen: Tienda de productos artesanales",
    "Plan técnico - tipo de servicio: E-commerce",
    'Plan técnico - stack sugerido: ["Node.js","PostgreSQL"]',
    'Plan técnico - módulos: ["Catálogo","Pagos"]',
    'Plan técnico - hallazgos visuales: ["Diseño adaptable"]',
    'Plan técnico - dudas abiertas: ["¿Cuántos productos iniciales?"]',
    'Plan técnico - servicios externos: {"incluidos":["Dominio"],"por_cuenta_cliente":["Hosting / servidor en la nube","Consumo de APIs"],"costo_externo_estimado_cop":"250000 COP","total_con_externos_cop":"3250000 COP"}',
    "node --env-file=.env src/export-copilot-spec.js session-123",
    "npm run proposal:docx -- session-123",
  ]) {
    assert.ok(discordPayload.content.includes(value));
  }

  const updateWithoutBriefChangesResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "test-webhook-secret",
      },
      body: JSON.stringify({
        type: "UPDATE",
        record: {
          session_id: "session-123",
          project_brief: { resumen: "Mismo plan" },
        },
        old_record: {
          session_id: "session-123",
          project_brief: { resumen: "Mismo plan" },
        },
      }),
    },
  );
  assert.equal(updateWithoutBriefChangesResponse.status, 200);
  assert.deepEqual(await updateWithoutBriefChangesResponse.json(), {
    ok: true,
    skipped: true,
    reason: "awaiting_client_confirmation",
  });
  assert.equal(discordRequests.length, 1);

  const updateWithBriefChangesResponse = await postWebhook({
    type: "UPDATE",
    record: makeReadyRecord({
      project_brief: {
        resumen: "Brief actualizado",
        estado_levantamiento: "pendiente_confirmacion",
        puntos_pendientes: ["Confirmar fecha objetivo"],
      },
    }),
    old_record: {
      project_brief: { estado_levantamiento: "en_progreso" },
    },
  });
  assert.equal(updateWithBriefChangesResponse.status, 200);
  assert.deepEqual(await updateWithBriefChangesResponse.json(), {
    ok: true,
    skipped: true,
    reason: "awaiting_client_confirmation",
  });
  assert.equal(discordRequests.length, 1);

  const alreadyCompleteResponse = await postWebhook({
    type: "UPDATE",
    record: makeReadyRecord(),
    old_record: {
      project_brief: { estado_levantamiento: "completo" },
    },
  });
  assert.equal(alreadyCompleteResponse.status, 200);
  assert.deepEqual(await alreadyCompleteResponse.json(), {
    ok: true,
    skipped: true,
    reason: "already_completed",
  });
  assert.equal(discordRequests.length, 1);

  const longLeadResponse = await postWebhook({
    type: "INSERT",
    record: makeReadyRecord({
      nombre: `${"N".repeat(1899)}${"😀".repeat(300)}`,
      session_id: "long-lead-session",
    }),
  });
  assert.equal(longLeadResponse.status, 200);
  assert.equal(discordRequests.length, 2);
  const truncatedDiscordContent = JSON.parse(
    discordRequests[1].options.body.get("payload_json"),
  ).content;
  assert.equal(truncatedDiscordContent.length, 1900);
  assert.doesNotMatch(truncatedDiscordContent, /[\uD800-\uDBFF]$/);

  messageQueryFails = true;
  const failedMessageQueryResponse = await postWebhook({
    type: "INSERT",
    record: makeReadyRecord({ session_id: "session/unsafe" }),
  });
  assert.equal(failedMessageQueryResponse.status, 200);
  assert.equal(discordRequests.length, 3);
  const failedQueryForm = discordRequests[2].options.body;
  assert.equal(
    failedQueryForm.get("files[0]").name,
    `${buildClientFileStem({
      session_id: "session/unsafe",
      nombre: "Ana",
    })}_spec.md`,
  );
  assert.match(
    await failedQueryForm.get("files[0]").text(),
    /No hay mensajes de chat disponibles/,
  );

  discordResponseOk = false;
  const discordErrorResponse = await postWebhook({
    type: "INSERT",
    record: makeReadyRecord({ session_id: "discord-failure-session" }),
  });
  assert.equal(discordErrorResponse.status, 502);
  assert.equal(discordRequests.length, 4);
  assert.deepEqual(await discordErrorResponse.json(), {
    error: "Error enviando notificacion",
  });

  process.env.DISCORD_WEBHOOK_URL = "https://example.com/webhook";
  const unconfiguredResponse = await postWebhook({
    type: "INSERT",
    record: makeReadyRecord({ session_id: "discord-unconfigured-session" }),
  });
  assert.equal(unconfiguredResponse.status, 503);
  assert.deepEqual(await unconfiguredResponse.json(), {
    error: "Notificaciones no configuradas",
  });
  assert.equal(discordRequests.length, 4);
});

test("chat validates and saves optional attribution with valid leads", async (t) => {
  const leadUpserts = [];
  const chatInserts = [];
  const aiRequests = [];
  const leadUpdates = [];
  const supabaseServer = createHttpServer(async (request, response) => {
    const body = await readJson(request);
    if (request.url.startsWith("/rest/v1/chat_messages")) {
      if (request.method === "GET") {
        const requestUrl = new URL(request.url, "http://localhost");
        const sessionId = requestUrl.searchParams
          .get("session_id")
          ?.replace(/^eq\./, "");
        const role = requestUrl.searchParams.get("role")?.replace(/^eq\./, "");
        let rows = chatInserts.filter(
          (entry) =>
            entry.session_id === sessionId &&
            (!role || entry.role === role),
        );
        if (requestUrl.searchParams.has("content")) {
          const contentFilter = requestUrl.searchParams.get("content");
          rows = rows.filter((entry) =>
            contentFilter?.includes("PROJECT_BRIEF")
              ? entry.content.includes("PROJECT_BRIEF:")
              : entry.content.includes("[imagen adjunta:"),
          );
          if (requestUrl.searchParams.get("limit") === "1") {
            respondJson(response, 200, rows.at(-1) ?? []);
          } else {
            respondJson(
              response,
              200,
              rows.map(({ content }) => ({ content })),
            );
          }
        } else {
          respondJson(
            response,
            200,
            rows.slice(-8).reverse().map(({ role: rowRole, content }) => ({
              role: rowRole,
              content,
            })),
          );
        }
      } else {
        chatInserts.push(body);
        response.writeHead(201);
        response.end();
      }
      return;
    }

    if (
      request.method === "GET" &&
      request.url.startsWith("/rest/v1/leads")
    ) {
      const requestUrl = new URL(request.url, "http://localhost");
      respondJson(
        response,
        200,
        requestUrl.searchParams.get("session_id") ===
          "eq.web-existing-lead"
          ? { id: "existing-lead-id", attachments_count: 0 }
          : [],
      );
      return;
    }

    if (
      request.method === "PATCH" &&
      request.url.startsWith("/rest/v1/leads")
    ) {
      leadUpdates.push(body);
      response.writeHead(204);
      response.end();
      return;
    }

    if (
      request.method === "POST" &&
      request.url.startsWith("/rest/v1/leads")
    ) {
      leadUpserts.push(body);
      response.writeHead(201);
      response.end();
      return;
    }

    respondJson(response, 404, { message: "Not found" });
  });
  const supabasePort = await listen(supabaseServer);
  const aiServer = createHttpServer(async (request, response) => {
    const body = await readJson(request);
    aiRequests.push(body);
    const lastContent = body.messages.at(-1).content;
    const text = Array.isArray(lastContent)
      ? lastContent.find((block) => block.type === "text")?.text
      : lastContent;
    let content =
      'Propuesta lista.\nLEAD_DATA: {"nombre":"Ana","contacto":"ana@example.com","proyecto":"Landing","presupuesto_cop":"1000000"}';
    if (text?.includes("levantamiento completo")) {
      content =
        'Resumen confirmado.\nLEAD_DATA: {"nombre":"Ana","contacto":"ana@example.com","proyecto":"Landing","presupuesto_cop":"1000000"}\nPROJECT_BRIEF: {"estado_levantamiento":"completo","resumen":"Landing para una marca","tipo_servicio":"landing","inversion_desarrollo_cop":"$950.000 COP","modulos":["Página principal"],"flujos_clave":["Consultar servicios"],"plan_demo_50_porciento":"Presentar una demo funcional.","servicios_externos":{"incluidos":[],"por_cuenta_cliente":[],"costo_externo_estimado_cop":"$0 COP","total_con_externos_cop":"$950.000 COP"}}';
    } else if (text?.includes("brief sin lead vacio")) {
      content = 'PROJECT_BRIEF: {"visual":"Dashboard"}';
    } else if (text?.includes("brief sin lead")) {
      content = 'Analisis.\nPROJECT_BRIEF: {"visual":"Dashboard"}';
    } else if (Array.isArray(lastContent)) {
      content =
        'Analisis visual.\nPROJECT_BRIEF: {"visual":"Dashboard limpio"}\nLEAD_DATA: {"nombre":"Ana","contacto":"ana@example.com","proyecto":"Landing","presupuesto_cop":"1000000"}';
    }
    respondJson(response, 200, {
      choices: [
        {
          message: {
            content,
          },
        },
      ],
    });
  });
  const aiPort = await listen(aiServer);
  const apiPort = await getAvailablePort();
  const apiServer = spawn(process.execPath, ["src/server.js"], {
    cwd: rootDir,
    env: {
      ...process.env,
      LOCAL_AI_URL: `http://127.0.0.1:${aiPort}/v1/chat/completions`,
      LOCAL_AI_API_KEY: "test-key",
      LOCAL_AI_MODEL: "test-model",
      VISION_AI_MODEL: "test-vision-model",
      SUPABASE_URL: `http://127.0.0.1:${supabasePort}`,
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
      PORT: String(apiPort),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let serverOutput = "";
  apiServer.stderr.setEncoding("utf8");
  apiServer.stderr.on("data", (chunk) => {
    serverOutput += chunk;
  });

  t.after(async () => {
    if (apiServer.exitCode === null) {
      await new Promise((resolve) => {
        apiServer.once("exit", resolve);
        apiServer.kill();
      });
    }
    await close(aiServer);
    await close(supabaseServer);
  });

  let response;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      response = await fetch(`http://127.0.0.1:${apiPort}/api/health`);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  if (!response) {
    assert.fail(`Chat server did not start: ${serverOutput}`);
  }
  assert.equal(response.status, 200);

  const invalidResponse = await fetch(`http://127.0.0.1:${apiPort}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: "web-session",
      message: "Quiero cotizar un proyecto especial",
      attribution: { utm_source: "s".repeat(101) },
    }),
  });
  assert.equal(invalidResponse.status, 400);
  assert.equal(leadUpserts.length, 0);

  const imageLimitData = Buffer.alloc(1.5 * 1024 * 1024 + 1).toString("base64");
  for (const invalidImage of [
    { mimeType: "image/png", dataUrl: "https://example.com/image.png" },
    { mimeType: "image/png", dataUrl: "data:image/jpeg;base64,aGVsbG8=" },
    { mimeType: "image/png", dataUrl: "data:image/png;base64,abc" },
    {
      mimeType: "image/png",
      dataUrl: `data:image/png;base64,${imageLimitData}`,
    },
  ]) {
    const invalidImageResponse = await fetch(
      `http://127.0.0.1:${apiPort}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: "web-invalid-image",
          message: "Analiza esta referencia",
          images: [invalidImage],
        }),
      },
    );
    assert.equal(invalidImageResponse.status, 400);
  }
  const tooManyImagesResponse = await fetch(
    `http://127.0.0.1:${apiPort}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "web-too-many-images",
        message: "Analiza estas referencias",
        images: Array.from({ length: 3 }, () => ({
          mimeType: "image/png",
          dataUrl: "data:image/png;base64,aGVsbG8=",
        })),
      }),
    },
  );
  assert.equal(tooManyImagesResponse.status, 400);
  assert.equal(aiRequests.length, 0);

  const attribution = {
    utm_source: "instagram",
    utm_medium: "social",
    utm_campaign: "navidad",
  };
  const camelCaseAttribution = {
    utmSource: "linkedin",
    utmMedium: "social",
    utmCampaign: "najas-systems-studio-2026-12-17",
  };
  for (const [index, extraBody, message, expectedLeadSaved] of [
    [1, { attribution }, "Cotizar un proyecto", false],
    [2, { attribution: camelCaseAttribution }, "Definir alcance", false],
    [3, {}, "levantamiento completo confirmado", true],
  ]) {
    const chatResponse = await fetch(`http://127.0.0.1:${apiPort}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: `web-session-${index}`,
        message,
        ...extraBody,
      }),
    });
    assert.equal(chatResponse.status, 200);
    assert.equal((await chatResponse.json()).leadSaved, expectedLeadSaved);
  }

  assert.equal(leadUpserts.length, 3);
  for (const [upsert, expected] of [
    [leadUpserts[0], attribution],
    [
      leadUpserts[1],
      {
        utm_source: camelCaseAttribution.utmSource,
        utm_medium: camelCaseAttribution.utmMedium,
        utm_campaign: camelCaseAttribution.utmCampaign,
      },
    ],
  ]) {
    assert.equal(upsert.utm_source, expected.utm_source);
    assert.equal(upsert.utm_medium, expected.utm_medium);
    assert.equal(upsert.utm_campaign, expected.utm_campaign);
    assert.notEqual(upsert.utm_source, null);
    assert.notEqual(upsert.utm_medium, null);
    assert.notEqual(upsert.utm_campaign, null);
  }
  assert.equal("utm_source" in leadUpserts[2], false);
  assert.equal("utm_medium" in leadUpserts[2], false);
  assert.equal("utm_campaign" in leadUpserts[2], false);

  const imageDataUrl = "data:image/png;base64,aGVsbG8=";
  const imageResponse = await fetch(`http://127.0.0.1:${apiPort}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: "web-image-session",
      message: "Analiza esta referencia",
      images: [{ mimeType: "image/png", dataUrl: imageDataUrl }],
    }),
  });
  assert.equal(imageResponse.status, 200);
  const imageResult = await imageResponse.json();
  assert.equal(imageResult.reply, "Analisis visual.");
  assert.equal(imageResult.reply.includes("PROJECT_BRIEF:"), false);
  assert.equal(leadUpserts.length, 4);
  assert.deepEqual(leadUpserts[3].project_brief, {
    visual: "Dashboard limpio",
  });
  assert.equal(leadUpserts[3].attachments_count, 1);
  const visionRequest = aiRequests.at(-1);
  assert.equal(visionRequest.model, "test-vision-model");
  assert.deepEqual(visionRequest.messages.at(-1).content, [
    { type: "text", text: "Analiza esta referencia" },
    { type: "image_url", image_url: { url: imageDataUrl } },
  ]);
  const storedImageMessage = chatInserts.find(
    (entry) =>
      entry.role === "user" &&
      entry.session_id === "web-image-session",
  );
  assert.equal(storedImageMessage.content, "Analiza esta referencia\n[imagen adjunta: 1]");
  assert.equal(storedImageMessage.content.includes("base64"), false);

  const briefOnlyResponse = await fetch(
    `http://127.0.0.1:${apiPort}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "web-brief-session",
        message: "brief sin lead",
        images: [{ mimeType: "image/png", dataUrl: imageDataUrl }],
      }),
    },
  );
  assert.equal(briefOnlyResponse.status, 200);
  assert.equal((await briefOnlyResponse.json()).reply, "Analisis.");
  assert.equal(leadUpserts.length, 4);

  const deferredLeadResponse = await fetch(
    `http://127.0.0.1:${apiPort}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "web-brief-session",
        message: "lead posterior",
      }),
    },
  );
  assert.equal(deferredLeadResponse.status, 200);
  assert.equal(leadUpserts.length, 5);
  assert.deepEqual(leadUpserts[4].project_brief, {
    visual: "Dashboard",
  });
  assert.equal(leadUpserts[4].attachments_count, 1);
  assert.equal(
    aiRequests.at(-1).messages.some(
      (entry) =>
        entry.role === "assistant" &&
        typeof entry.content === "string" &&
        entry.content.includes("PROJECT_BRIEF:"),
    ),
    false,
  );

  const hiddenOnlyBriefResponse = await fetch(
    `http://127.0.0.1:${apiPort}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "web-hidden-brief",
        message: "brief sin lead vacio",
      }),
    },
  );
  const hiddenOnlyBriefResult = await hiddenOnlyBriefResponse.json();
  assert.equal(hiddenOnlyBriefResponse.status, 200);
  assert.doesNotMatch(hiddenOnlyBriefResult.reply, /PROJECT_BRIEF/);
  assert.doesNotMatch(hiddenOnlyBriefResult.reply, /ya registramos tus datos/i);

  const existingLeadBriefResponse = await fetch(
    `http://127.0.0.1:${apiPort}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "web-existing-lead",
        message: "brief sin lead",
        images: [{ mimeType: "image/png", dataUrl: imageDataUrl }],
      }),
    },
  );
  assert.equal(existingLeadBriefResponse.status, 200);
  assert.equal(leadUpserts.length, 5);
  assert.deepEqual(leadUpdates, [
    { project_brief: { visual: "Dashboard" }, attachments_count: 1 },
  ]);
});

test("serverless import stays healthy and reports incomplete configuration", async (t) => {
  const tempRoot = mkdtempSync(path.join(rootDir, ".serverless-test-"));
  const tempSrc = path.join(tempRoot, "deployed", "src");
  mkdirSync(tempSrc, { recursive: true });
  mkdirSync(path.join(tempRoot, "public"));
  writeFileSync(
    path.join(tempRoot, "public", "index.html"),
    "<!doctype html><title>cwd static fallback</title>",
  );
  copyFileSync(
    path.join(rootDir, "src", "server.js"),
    path.join(tempSrc, "server.js"),
  );
  copyFileSync(
    path.join(rootDir, "src", "chat-utils.js"),
    path.join(tempSrc, "chat-utils.js"),
  );
  copyFileSync(
    path.join(rootDir, "src", "spec-utils.js"),
    path.join(tempSrc, "spec-utils.js"),
  );

  const serverProcess = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        import handler, { app as namedApp } from "./deployed/src/server.js";
        if (typeof handler !== "function") throw new Error("Default export is not a function");
        const server = namedApp.listen(0, "127.0.0.1", () => {
          console.log(server.address().port);
        });
      `,
    ],
    {
      cwd: tempRoot,
      env: {
        ...process.env,
        VERCEL: "1",
        LOCAL_AI_URL: "",
        LOCAL_AI_API_KEY: "",
        LOCAL_AI_MODEL: "",
        SUPABASE_URL: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
        ALLOWED_ORIGINS: "  https://allowed.example///  ",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let serverOutput = "";
  let port;
  serverProcess.stdout.setEncoding("utf8");
  serverProcess.stderr.setEncoding("utf8");
  serverProcess.stdout.on("data", (chunk) => {
    serverOutput += chunk;
  });
  serverProcess.stderr.on("data", (chunk) => {
    serverOutput += chunk;
  });

  t.after(async () => {
    if (serverProcess.exitCode === null) {
      await new Promise((resolve) => {
        serverProcess.once("exit", resolve);
        serverProcess.kill();
      });
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  port = await new Promise((resolve, reject) => {
    serverProcess.stdout.on("data", (chunk) => {
      const match = chunk.match(/\b(\d+)\r?\n/);
      if (match) {
        resolve(Number(match[1]));
      }
    });
    serverProcess.once("error", reject);
    serverProcess.once("exit", (code) => {
      reject(new Error(`Imported server exited with ${code}: ${serverOutput}`));
    });
  });

  const healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(healthResponse.status, 200);
  assert.deepEqual(await healthResponse.json(), { status: "ok" });

  const allowedOriginResponse = await fetch(
    `http://127.0.0.1:${port}/api/health`,
    { headers: { Origin: "https://allowed.example" } },
  );
  assert.equal(allowedOriginResponse.status, 200);
  assert.equal(
    allowedOriginResponse.headers.get("access-control-allow-origin"),
    "https://allowed.example",
  );

  const sameOriginResponse = await fetch(
    `http://127.0.0.1:${port}/api/health`,
    { headers: { Origin: `http://127.0.0.1:${port}` } },
  );
  assert.equal(sameOriginResponse.status, 200);
  assert.equal(
    sameOriginResponse.headers.get("access-control-allow-origin"),
    `http://127.0.0.1:${port}`,
  );

  const forwardedHostResponse = await fetch(
    `http://127.0.0.1:${port}/api/health`,
    {
      headers: {
        Origin: "https://vercel.example",
        "x-forwarded-host": "vercel.example",
      },
    },
  );
  assert.equal(forwardedHostResponse.status, 200);
  assert.equal(
    forwardedHostResponse.headers.get("access-control-allow-origin"),
    "https://vercel.example",
  );

  const rejectedOriginResponse = await fetch(
    `http://127.0.0.1:${port}/api/health`,
    { headers: { Origin: "https://external.example" } },
  );
  assert.equal(rejectedOriginResponse.status, 403);
  assert.deepEqual(await rejectedOriginResponse.json(), {
    error: "Origen no permitido",
  });

  const rootResponse = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(rootResponse.status, 200);
  assert.match(await rootResponse.text(), /cwd static fallback/);

  const faviconResponse = await fetch(
    `http://127.0.0.1:${port}/favicon.ico`,
  );
  assert.equal(faviconResponse.status, 204);
  assert.equal(await faviconResponse.text(), "");

  const chatResponse = await fetch(`http://127.0.0.1:${port}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: "web-session", message: "Hola" }),
  });
  assert.equal(chatResponse.status, 503);
  assert.deepEqual(await chatResponse.json(), {
    error: "Configuracion incompleta del servidor",
  });
  for (const name of [
    "LOCAL_AI_URL",
    "LOCAL_AI_API_KEY",
    "LOCAL_AI_MODEL",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "system-prompt.md",
    "faq.json",
  ]) {
    assert.ok(serverOutput.includes(name), `server should report ${name} without its value`);
  }

  const vercelConfig = JSON.parse(
    readFileSync(fileURLToPath(new URL("../vercel.json", import.meta.url)), "utf8"),
  );
  assert.equal(
    vercelConfig.functions["src/server.js"].includeFiles,
    "{config,public}/**",
  );
  assert.equal("rewrites" in vercelConfig, false);

  const packageJson = JSON.parse(
    readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
  );
  assert.equal(packageJson.main, "src/server.js");
});

test("chat returns 503 when the Supabase URL is not HTTP(S)", async (t) => {
  const serverProcess = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        import { app } from "./src/server.js";
        const server = app.listen(0, "127.0.0.1", () => {
          console.log(server.address().port);
        });
      `,
    ],
    {
      cwd: rootDir,
      env: {
        ...process.env,
        VERCEL: "1",
        LOCAL_AI_URL: "http://127.0.0.1:1/v1/chat/completions",
        LOCAL_AI_API_KEY: "test-key",
        LOCAL_AI_MODEL: "test-model",
        SUPABASE_URL: "ftp://invalid.example",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let serverOutput = "";
  serverProcess.stdout.setEncoding("utf8");
  serverProcess.stderr.setEncoding("utf8");
  serverProcess.stdout.on("data", (chunk) => {
    serverOutput += chunk;
  });
  serverProcess.stderr.on("data", (chunk) => {
    serverOutput += chunk;
  });

  t.after(async () => {
    if (serverProcess.exitCode === null) {
      await new Promise((resolve) => {
        serverProcess.once("exit", resolve);
        serverProcess.kill();
      });
    }
  });

  const port = await new Promise((resolve, reject) => {
    serverProcess.stdout.on("data", (chunk) => {
      const match = chunk.match(/\b(\d+)\r?\n/);
      if (match) {
        resolve(Number(match[1]));
      }
    });
    serverProcess.once("error", reject);
    serverProcess.once("exit", (code) => {
      reject(new Error(`Imported server exited with ${code}: ${serverOutput}`));
    });
  });

  const healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(healthResponse.status, 200);
  assert.deepEqual(await healthResponse.json(), { status: "ok" });

  const chatResponse = await fetch(`http://127.0.0.1:${port}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: "web-session", message: "Hola" }),
  });
  assert.equal(chatResponse.status, 503);
  assert.deepEqual(await chatResponse.json(), {
    error: "Configuracion incompleta del servidor",
  });
});
