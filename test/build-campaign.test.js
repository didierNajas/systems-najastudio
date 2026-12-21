import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildCampaign } from "../src/build-campaign.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedPosts = {
  instagram: {
    service: "landing",
    price: 950000,
  },
  linkedin: {
    service: "sistemas-apis",
    price: 3200000,
  },
  tiktok: {
    service: "chat-ia",
    price: 1800000,
  },
};

test("buildCampaign retries invalid JSON once and saves unpublished drafts", async () => {
  const assetsDir = await mkdtemp(path.join(os.tmpdir(), "najas-campaign-"));
  const expectedSystemPrompt = (
    await readFile(path.join(rootDir, "config", "system-prompt.md"), "utf8")
  ).trim();
  const attempts = new Map();
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push({ authorization: request.headers.authorization, body });

    const prompt = body.messages.at(-1).content;
    const channel = prompt.match(/Canal: (instagram|linkedin|tiktok)/)?.[1];
    const utmUrl = prompt.match(/URL de destino con UTM: (\S+)/)?.[1];
    const attempt = (attempts.get(channel) || 0) + 1;
    attempts.set(channel, attempt);
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                attempt === 1
                  ? "respuesta sin JSON"
                  : JSON.stringify({
                      hook: "Una solución para tu negocio.",
                      copy: "Conoce nuestros servicios.",
                      cta: "Hablemos",
                      hashtags: ["#NajasSystems"],
                    }),
            },
          },
        ],
      }),
    );
  });

  try {
    await Promise.all(
      [
        "landing_4x5.png",
        "sistemas-apis_16x9.webp",
        "chat-ia_9x16.mp4",
        "campana_sin_servicio.png",
      ].map((filename) => writeFile(path.join(assetsDir, filename), "")),
    );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();

    await buildCampaign({
      CAMPAIGN_ASSETS_DIR: assetsDir,
      PUBLIC_LANDING_URL: "https://najas.example/",
      LOCAL_AI_URL: `http://127.0.0.1:${address.port}/v1/chat/completions`,
      LOCAL_AI_API_KEY: "test-secret",
      LOCAL_AI_MODEL: "test-model",
      LOCAL_AI_TIMEOUT_MS: "3000",
    });

    assert.equal(requests.length, 6);
    assert.deepEqual([...attempts.values()], [2, 2, 2]);
    assert.ok(requests.every(({ authorization }) => authorization === "Bearer test-secret"));
    assert.ok(
      requests.every(
        ({ body }) =>
          body.stream === false &&
          body.messages[0].role === "system" &&
          body.messages[0].content === expectedSystemPrompt,
      ),
    );
    const editorialRequirements = [
      ["instagram", "desde $950.000 COP", "1 a 2 semanas"],
      ["linkedin", "desde $3.200.000 COP", "3 a 8 semanas"],
      ["tiktok", "desde $1.800.000 COP", "1 a 3 semanas"],
    ];
    for (const [channel, price, timeframe] of editorialRequirements) {
      const prompt = requests.find(({ body }) =>
        body.messages.at(-1).content.includes(`Canal: ${channel}`),
      ).body.messages.at(-1).content;
      assert.ok(prompt.includes(price));
      assert.ok(prompt.includes(timeframe));
      assert.match(prompt, /costos externos de dominio, hosting y consumo de APIs.*aparte/i);
      assert.match(prompt, /¡Descubre!/);
      assert.match(prompt, /¡Hola TikTok!/);
      assert.match(prompt, /el más avanzado/);
      assert.match(prompt, /cotización gratuita/);
      assert.match(prompt, /español natural de Colombia/i);
    }

    const outputDir = path.join(assetsDir, "salidas");
    const latest = JSON.parse(
      await readFile(path.join(outputDir, "ultima-campana.json"), "utf8"),
    );
    const outputFiles = await readdir(outputDir);
    const dailyJsonName = outputFiles.find((filename) =>
      /^\d{4}-\d{2}-\d{2}_campana\.json$/.test(filename),
    );
    const dailyMarkdownName = outputFiles.find((filename) =>
      /^\d{4}-\d{2}-\d{2}_campana\.md$/.test(filename),
    );

    assert.equal(latest.entries.length, 3);
    for (const entry of latest.entries) {
      assert.equal(entry.status, "pending_review");
      assert.equal(entry.service, expectedPosts[entry.channel].service);
      assert.equal(entry.expectedPrice, expectedPosts[entry.channel].price);
      assert.equal(
        new URL(entry.utmUrl).searchParams.get("utm_source"),
        entry.channel,
      );
    }
    assert.ok(dailyJsonName);
    assert.ok(dailyMarkdownName);
    assert.equal(
      JSON.parse(await readFile(path.join(outputDir, dailyJsonName), "utf8")).entries.length,
      3,
    );
    assert.match(await readFile(path.join(outputDir, dailyMarkdownName), "utf8"), /pending_review/);
    assert.doesNotMatch(JSON.stringify(latest), /test-secret/);
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await rm(assetsDir, { recursive: true, force: true });
  }
});
