import { z } from "zod";

const leadSchema = z.object({
  nombre: z.string().trim().min(1).max(200),
  contacto: z.string().trim().min(3).max(200),
  proyecto: z.string().trim().min(1).max(200),
  presupuesto_cop: z.string().trim().min(1).max(120),
});

export function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findBestFaq(message, faqItems) {
  const normalized = normalizeText(message);
  if (!normalized) return null;
  if (
    message.includes("@") ||
    /(?:\d[\s().+-]*){7,}/.test(message) ||
    /\b(?:whatsapp|correo|email|presupuesto|cop|soy|mi nombre|confirmo|cotizar|cotizacion)\b/.test(
      normalized,
    )
  ) {
    return null;
  }

  const scored = faqItems
    .map((item) => {
      let score = 0;
      for (const kw of item.keywords || []) {
        const normKw = normalizeText(kw);
        if (!normKw) continue;
        if (normalized.includes(normKw)) {
          const words = normKw.split(" ").length;
          score += words > 1 ? words * 2 : 1;
        }
      }
      return { item, score };
    })
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return null;
  if (scored.length > 1 && scored[0].score === scored[1].score) return null;
  return scored[0].item;
}

export function extractLeadData(rawReply) {
  const lines = rawReply.split(/\r?\n/);
  let leadPayload = null;
  const visibleLines = [];
  const errors = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("LEAD_DATA:")) {
      const jsonText = trimmed.slice("LEAD_DATA:".length).trim();
      try {
        const parsed = JSON.parse(jsonText);
        const validated = leadSchema.safeParse(parsed);
        if (validated.success) {
          leadPayload = validated.data;
        } else {
          errors.push("LEAD_DATA invalido segun esquema");
        }
      } catch {
        errors.push("LEAD_DATA con JSON mal formado");
      }
      continue;
    }
    visibleLines.push(line);
  }

  return {
    cleanReply: visibleLines.join("\n").trim(),
    leadPayload,
    errors,
  };
}

export function extractProjectBrief(rawText) {
  const lines = rawText.split(/\r?\n/);
  let brief = null;
  const visibleLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("PROJECT_BRIEF:")) {
      try {
        brief = JSON.parse(trimmed.slice("PROJECT_BRIEF:".length).trim());
      } catch {
        // Keep the last successfully parsed brief.
      }
      continue;
    }
    visibleLines.push(line);
  }

  return {
    cleanReply: visibleLines.join("\n").trim(),
    brief,
  };
}
