import assert from "node:assert/strict";
import test from "node:test";
import {
  SERVICE_PRICES,
  buildUtmUrl,
  extractJsonPayload,
  inferAssetMetadata,
  selectAssetForChannel,
  validatePostPayload,
} from "../src/campaign-utils.js";

test("inferAssetMetadata recognizes service, price, aspect, and extension", () => {
  assert.deepEqual(
    inferAssetMetadata("landing_4x5.png"),
    {
      filename: "landing_4x5.png",
      service: "landing",
      expectedPrice: SERVICE_PRICES.landing,
      aspect: "4x5",
      ext: ".png",
    },
  );
  assert.deepEqual(
    inferAssetMetadata("sistemas-apis_16x9.webp"),
    {
      filename: "sistemas-apis_16x9.webp",
      service: "sistemas-apis",
      expectedPrice: SERVICE_PRICES["sistemas-apis"],
      aspect: "16x9",
      ext: ".webp",
    },
  );
  assert.deepEqual(
    inferAssetMetadata("chat-ia_9x16.MP4"),
    {
      filename: "chat-ia_9x16.MP4",
      service: "chat-ia",
      expectedPrice: SERVICE_PRICES["chat-ia"],
      aspect: "9x16",
      ext: ".mp4",
    },
  );
  assert.deepEqual(inferAssetMetadata("landing.jpg"), {
    filename: "landing.jpg",
    service: "landing",
    expectedPrice: SERVICE_PRICES.landing,
    aspect: null,
    ext: ".jpg",
  });
  assert.equal(inferAssetMetadata("campana_sin_servicio.png"), null);
  assert.equal(inferAssetMetadata("landing.svg"), null);
});

test("selectAssetForChannel prioritizes the appropriate format", () => {
  const assets = [
    inferAssetMetadata("landing_4x5.png"),
    inferAssetMetadata("chat-ia_9x16.png"),
    inferAssetMetadata("sistemas-apis_9x16.mp4"),
    inferAssetMetadata("landing_16x9.webp"),
  ];

  assert.equal(
    selectAssetForChannel(assets, "tiktok")?.filename,
    "sistemas-apis_9x16.mp4",
  );
  assert.equal(
    selectAssetForChannel(assets, "instagram")?.filename,
    "landing_4x5.png",
  );
  assert.equal(
    selectAssetForChannel(assets, "linkedin")?.filename,
    "landing_16x9.webp",
  );
  assert.equal(selectAssetForChannel([], "instagram"), null);
});

test("buildUtmUrl adds channel and campaign UTM parameters", () => {
  const result = new URL(
    buildUtmUrl("https://najas.example/landing?ref=home", "instagram", "semana-1"),
  );

  assert.equal(result.origin + result.pathname, "https://najas.example/landing");
  assert.equal(result.searchParams.get("ref"), "home");
  assert.equal(result.searchParams.get("utm_source"), "instagram");
  assert.equal(result.searchParams.get("utm_medium"), "social");
  assert.equal(result.searchParams.get("utm_campaign"), "semana-1");
  assert.throws(
    () => buildUtmUrl("https://user:credential@najas.example/", "instagram", "week"),
    /must not include embedded credentials/,
  );
  assert.throws(
    () =>
      buildUtmUrl(
        "https://najas.example/?access_token=not-a-real-token",
        "instagram",
        "week",
      ),
    /must not include credential query parameters/,
  );
});

test("extractJsonPayload removes Markdown fences and rejects invalid JSON", () => {
  assert.deepEqual(
    extractJsonPayload('```json\n{"channel":"instagram"}\n```'),
    { channel: "instagram" },
  );
  assert.deepEqual(extractJsonPayload('```json\n[{"ok":true}]\n```'), [
    { ok: true },
  ]);
  assert.equal(extractJsonPayload("```json\n{invalid}\n```"), null);
  assert.equal(extractJsonPayload("texto sin JSON"), null);
});

test("validatePostPayload accepts the service price and ignores percentages", () => {
  const result = validatePostPayload(
    {
      channel: "instagram",
      hook: "Invierte $950.000 COP en tu landing.",
      copy: "Paga 50% para iniciar.",
      cta: "Hablemos",
      hashtags: ["#NajasSystems"],
      utmUrl: "https://najas.example/?utm_source=instagram",
    },
    SERVICE_PRICES.landing,
  );

  assert.equal(result.success, true);
});

test("validatePostPayload normalizes space- and comma-separated hashtags", () => {
  const result = validatePostPayload(
    {
      channel: "instagram",
      hook: "Invierte $950.000 COP en tu landing.",
      copy: "Paga 50% para iniciar.",
      cta: "Hablemos",
      hashtags: "#NajasSystems #Landing, #Bogota",
      utmUrl: "https://najas.example/?utm_source=instagram",
    },
    SERVICE_PRICES.landing,
  );

  assert.equal(result.success, true);
  assert.deepEqual(result.data.hashtags, [
    "#NajasSystems",
    "#Landing",
    "#Bogota",
  ]);
});

test("validatePostPayload removes spaces and hyphens and adds hashtag prefixes", () => {
  const result = validatePostPayload(
    {
      channel: "instagram",
      hook: "Invierte $950.000 COP en tu landing.",
      copy: "Paga 50% para iniciar.",
      cta: "Hablemos",
      hashtags: ["apisa medida", "landingpage", "#chat-ia"],
      utmUrl: "https://najas.example/?utm_source=instagram",
    },
    SERVICE_PRICES.landing,
  );

  assert.equal(result.success, true);
  assert.deepEqual(result.data.hashtags, [
    "#apisamedida",
    "#landingpage",
    "#chatia",
  ]);
});

test("validatePostPayload reports missing field names without values", () => {
  const result = validatePostPayload(
    {
      channel: "instagram",
      copy: "Conoce nuestros servicios.",
      cta: "Hablemos",
      hashtags: ["#NajasSystems"],
    },
    SERVICE_PRICES.landing,
  );

  assert.equal(result.success, false);
  assert.deepEqual(result.fields, ["hook", "utmUrl"]);
});

test("validatePostPayload rejects unknown and mismatched monetary amounts", () => {
  const payload = {
    channel: "instagram",
    hook: "Invierte $500.000 en tu landing.",
    copy: "Paga 50% para iniciar.",
    cta: "Hablemos",
    hashtags: ["#NajasSystems"],
    utmUrl: "https://najas.example/",
  };
  const plainCopPayload = {
    ...payload,
    hook: "Invierte 1.200.000 COP en tu landing.",
  };

  assert.equal(
    validatePostPayload(payload, SERVICE_PRICES.landing).success,
    false,
  );
  assert.equal(
    validatePostPayload(plainCopPayload, SERVICE_PRICES.landing).success,
    false,
  );
});
