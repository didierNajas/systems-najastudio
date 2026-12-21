import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  extractProjectBrief,
  extractLeadData,
  findBestFaq,
  normalizeText,
} from "../src/chat-utils.js";

const faqItems = JSON.parse(
  readFileSync(new URL("../config/faq.json", import.meta.url), "utf8"),
);

test("normalizeText lowercases, removes accents and punctuation", () => {
  assert.equal(normalizeText("  Cotización, POR EMAIL! "), "cotizacion por email");
});

test("findBestFaq matches the exact informational FAQ", () => {
  assert.equal(
    findBestFaq("precio landing page", faqItems)?.id,
    "precio-landing-page-sitio-web",
  );
});

test("findBestFaq returns null for tied and insufficient scores", () => {
  const tiedFaqs = [
    { id: "first", keywords: ["precio landing"] },
    { id: "second", keywords: ["precio landing"] },
  ];
  const lowScoreFaqs = [{ id: "low-score", keywords: ["precio"] }];

  assert.equal(findBestFaq("precio landing", tiedFaqs), null);
  assert.equal(findBestFaq("precio", lowScoreFaqs), null);
});

test("findBestFaq bypasses FAQ matching for contact or purchase intent", () => {
  const leadMessages = [
    "precio landing page con mi correo ana@example.com",
    "precio landing page, llamame al 300-123-4567",
    "precio landing page whatsapp",
    "precio landing page correo",
    "precio landing page email",
    "precio landing page presupuesto",
    "precio landing page 100000 COP",
    "precio landing page soy Ana",
    "precio landing page mi nombre es Ana",
    "precio landing page confirmo",
    "precio landing page quiero cotizar",
    "precio landing page cotización",
  ];

  for (const message of leadMessages) {
    assert.equal(findBestFaq(message, faqItems), null, message);
  }
});

test("extractLeadData hides valid LEAD_DATA and returns its payload", () => {
  const result = extractLeadData(
    'Propuesta lista.\nLEAD_DATA: {"nombre":"Ana","contacto":"ana@example.com","proyecto":"Landing","presupuesto_cop":"1000000"}\nGracias.',
  );

  assert.deepEqual(result, {
    cleanReply: "Propuesta lista.\nGracias.",
    leadPayload: {
      nombre: "Ana",
      contacto: "ana@example.com",
      proyecto: "Landing",
      presupuesto_cop: "1000000",
    },
    errors: [],
  });
});

test("extractLeadData safely hides malformed and incomplete LEAD_DATA", () => {
  assert.deepEqual(extractLeadData("Antes\nLEAD_DATA: {no es JSON}\nDespués"), {
    cleanReply: "Antes\nDespués",
    leadPayload: null,
    errors: ["LEAD_DATA con JSON mal formado"],
  });

  assert.deepEqual(
    extractLeadData('Antes\nLEAD_DATA: {"nombre":"Ana"}\nDespués'),
    {
      cleanReply: "Antes\nDespués",
      leadPayload: null,
      errors: ["LEAD_DATA invalido segun esquema"],
    },
  );
});

test("extractProjectBrief hides and parses valid PROJECT_BRIEF lines", () => {
  const result = extractProjectBrief(
    'Antes.\nPROJECT_BRIEF: {"visual":"Dashboard limpio","stack":"Node.js"}\nDespues.',
  );

  assert.deepEqual(result, {
    cleanReply: "Antes.\nDespues.",
    brief: { visual: "Dashboard limpio", stack: "Node.js" },
  });
});

test("extractProjectBrief hides malformed PROJECT_BRIEF lines", () => {
  assert.deepEqual(
    extractProjectBrief("Antes.\nPROJECT_BRIEF: {no es JSON}\nDespues."),
    { cleanReply: "Antes.\nDespues.", brief: null },
  );
});
