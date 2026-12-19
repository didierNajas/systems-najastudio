import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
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
