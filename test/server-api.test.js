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
  const discordRequests = [];
  let discordResponseOk = true;
  let server;

  process.env.LEAD_WEBHOOK_SECRET = "test-webhook-secret";
  process.env.DISCORD_WEBHOOK_URL =
    "https://discord.com/api/webhooks/test-id/test-token";
  globalThis.fetch = async (input, options) => {
    discordRequests.push({ url: String(input), options });
    return { ok: discordResponseOk, status: discordResponseOk ? 204 : 500 };
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const apiUrl = `http://127.0.0.1:${server.address().port}`;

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

  const successResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "test-webhook-secret",
      },
      body: JSON.stringify({
        record: {
          nombre: "Ana",
          contacto: "ana@example.com",
          proyecto: "Landing",
          presupuesto_cop: 1000000,
          utm_source: "instagram",
          utm_medium: "social",
          utm_campaign: "navidad",
          session_id: "session-123",
        },
      }),
    },
  );
  assert.equal(successResponse.status, 200);
  assert.deepEqual(await successResponse.json(), { ok: true });
  assert.equal(discordRequests.length, 1);
  assert.equal(
    discordRequests[0].url,
    "https://discord.com/api/webhooks/test-id/test-token",
  );
  assert.equal(discordRequests[0].options.method, "POST");
  const discordPayload = JSON.parse(discordRequests[0].options.body);
  assert.equal(discordPayload.allowed_mentions.parse.length, 0);
  assert.ok(discordPayload.content.length <= 1900);
  for (const value of [
    "Ana",
    "ana@example.com",
    "Landing",
    "1000000",
    "instagram",
    "social",
    "navidad",
    "session-123",
  ]) {
    assert.ok(discordPayload.content.includes(value));
  }

  const longLeadResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "test-webhook-secret",
      },
      body: JSON.stringify({ nombre: "N".repeat(2500) }),
    },
  );
  assert.equal(longLeadResponse.status, 200);
  assert.equal(discordRequests.length, 2);
  assert.equal(
    JSON.parse(discordRequests[1].options.body).content.length,
    1900,
  );

  discordResponseOk = false;
  const discordErrorResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "test-webhook-secret",
      },
      body: JSON.stringify({ nombre: "Ana" }),
    },
  );
  assert.equal(discordErrorResponse.status, 502);
  assert.deepEqual(await discordErrorResponse.json(), {
    error: "Error enviando notificacion",
  });

  process.env.DISCORD_WEBHOOK_URL = "https://example.com/webhook";
  const unconfiguredResponse = await originalFetch(
    `${apiUrl}/api/webhooks/lead-created`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": "test-webhook-secret",
      },
      body: JSON.stringify({ nombre: "Ana" }),
    },
  );
  assert.equal(unconfiguredResponse.status, 503);
  assert.deepEqual(await unconfiguredResponse.json(), {
    error: "Notificaciones no configuradas",
  });
  assert.equal(discordRequests.length, 3);
});

test("chat validates and saves optional attribution with valid leads", async (t) => {
  const leadUpserts = [];
  const supabaseServer = createHttpServer(async (request, response) => {
    const body = await readJson(request);
    if (request.url.startsWith("/rest/v1/chat_messages")) {
      if (request.method === "GET") {
        respondJson(response, 200, []);
      } else {
        response.writeHead(201);
        response.end();
      }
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
  const aiServer = createHttpServer((_request, response) => {
    respondJson(response, 200, {
      choices: [
        {
          message: {
            content:
              'Propuesta lista.\nLEAD_DATA: {"nombre":"Ana","contacto":"ana@example.com","proyecto":"Landing","presupuesto_cop":"1000000"}',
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
  for (const [index, extraBody] of [
    [1, { attribution }],
    [2, { attribution: camelCaseAttribution }],
    [3, {}],
  ]) {
    const chatResponse = await fetch(`http://127.0.0.1:${apiPort}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: `web-session-${index}`,
        message: "Quiero diseñar una experiencia interactiva para una marca",
        ...extraBody,
      }),
    });
    assert.equal(chatResponse.status, 200);
    assert.equal((await chatResponse.json()).leadSaved, true);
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
