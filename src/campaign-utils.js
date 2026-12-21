import path from "node:path";
import { z } from "zod";

export const SERVICE_PRICES = {
  landing: 950000,
  "chat-ia": 1800000,
  "sistemas-apis": 3200000,
};

const CHANNELS = ["instagram", "linkedin", "tiktok"];
const ALLOWED_EXTENSIONS = new Set([".png", ".jpg", ".webp", ".mp4"]);
const ALLOWED_PRICES = new Set(Object.values(SERVICE_PRICES));
const ALLOWED_ASPECTS = new Set(["4x5", "16x9", "9x16", null]);

const hashtagSchema = z
  .string()
  .trim()
  .min(1)
  .transform((hashtag) => {
    const normalized = hashtag.replace(/[\s-]+/g, "");
    return normalized.startsWith("#") ? normalized : `#${normalized}`;
  });
const hashtagArraySchema = z.array(hashtagSchema);
const hashtagsSchema = z.union([
  hashtagArraySchema,
  z
    .string()
    .trim()
    .min(1)
    .transform((hashtags) => hashtags.split(/[\s,]+/).filter(Boolean))
    .pipe(hashtagArraySchema.min(1)),
]);

const postSchema = z.object({
  channel: z.enum(CHANNELS),
  hook: z.string().trim().min(1),
  copy: z.string().trim().min(1),
  cta: z.string().trim().min(1),
  hashtags: hashtagsSchema,
  utmUrl: z.string().url(),
});

function normalizeFilename(filename) {
  return filename
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_-]+/g, " ");
}

function inferService(filename) {
  const normalized = normalizeFilename(filename);
  const matches = [];

  if (/\blanding\b/.test(normalized)) matches.push("landing");
  if (/\bsistemas?(?:\s+web)?(?:\s+apis?)?\b|\bapis?\b/.test(normalized)) {
    matches.push("sistemas-apis");
  }
  if (
    /\b(?:chat\s*ia|chatbots?|automatizaciones?|inteligencia\s+artificial|ia)\b/.test(
      normalized,
    )
  ) {
    matches.push("chat-ia");
  }

  return matches.length === 1 ? matches[0] : null;
}

function inferAspect(filename) {
  const normalized = normalizeFilename(filename).replaceAll("×", "x");
  const match = normalized.match(
    /(?:^|[^a-z0-9])(4\s*x\s*5|16\s*x\s*9|9\s*x\s*16)(?:$|[^a-z0-9])/,
  );
  return match?.[1].replaceAll(/\s/g, "") || null;
}

export function inferAssetMetadata(filename) {
  if (typeof filename !== "string" || !filename.trim()) return null;

  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) return null;

  const service = inferService(filename);
  if (!service) return null;

  return {
    filename,
    service,
    expectedPrice: SERVICE_PRICES[service],
    aspect: inferAspect(filename),
    ext,
  };
}

function assetRank(asset, channel) {
  if (channel === "tiktok") {
    if (asset.aspect === "9x16" && asset.ext === ".mp4") return 0;
    if (asset.aspect === "9x16") return 1;
    if (asset.ext === ".mp4") return 2;
    return 3;
  }

  if (channel === "instagram") {
    if (asset.aspect === "4x5") return 0;
    if (asset.aspect === "9x16") return 1;
    return 2;
  }

  if (asset.aspect === "16x9") return 0;
  if (asset.aspect === "4x5") return 1;
  return 2;
}

export function selectAssetForChannel(assets, channel) {
  if (!CHANNELS.includes(channel) || !Array.isArray(assets)) return null;

  return (
    assets
      .filter(
        (asset) =>
          asset &&
          Object.hasOwn(SERVICE_PRICES, asset.service) &&
          asset.expectedPrice === SERVICE_PRICES[asset.service] &&
          ALLOWED_EXTENSIONS.has(asset.ext) &&
          ALLOWED_ASPECTS.has(asset.aspect),
      )
      .map((asset, index) => ({ asset, index, rank: assetRank(asset, channel) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)[0]?.asset ?? null
  );
}

export function buildUtmUrl(baseUrl, channel, campaignSlug) {
  if (!CHANNELS.includes(channel)) {
    throw new TypeError(`Unsupported campaign channel: ${channel}`);
  }

  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError("baseUrl must be a valid URL.");
  }
  if (url.username || url.password) {
    throw new TypeError("baseUrl must not include embedded credentials.");
  }
  if (
    [...url.searchParams.keys()].some((key) =>
      /^(?:api[_-]?key|access[_-]?token|auth(?:orization)?|credential|password|secret|token)$/i.test(
        key,
      ),
    )
  ) {
    throw new TypeError("baseUrl must not include credential query parameters.");
  }
  url.searchParams.set("utm_source", channel);
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", campaignSlug);
  return url.toString();
}

export function extractJsonPayload(rawText) {
  if (typeof rawText !== "string") return null;

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    const payload = JSON.parse(cleaned);
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

function extractMonetaryAmounts(text) {
  const amounts = [];
  const patterns = [
    /\$\s*(\d+(?:[.,\s]\d+)*)/g,
    /(?<![\d.,])(\d+(?:[.,\s]\d+)*)\s*COP\b/gi,
  ];

  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const afterAmount = text.slice(match.index + match[0].length);
      if (afterAmount.match(/^\s*%/)) continue;
      const amount = Number(match[1].replace(/[.,\s]/g, ""));
      if (Number.isSafeInteger(amount)) amounts.push(amount);
    }
  }

  return amounts;
}

export function validatePostPayload(payload, expectedPrice) {
  const schema = postSchema.superRefine((post, context) => {
    if (!ALLOWED_PRICES.has(expectedPrice)) {
      context.addIssue({
        code: "custom",
        message: "Expected price is not an authorized service price",
      });
    }

    for (const amount of extractMonetaryAmounts(`${post.hook}\n${post.copy}`)) {
      if (!ALLOWED_PRICES.has(amount)) {
        context.addIssue({
          code: "custom",
          message: "Post contains an unauthorized monetary amount",
        });
      } else if (amount !== expectedPrice) {
        context.addIssue({
          code: "custom",
          message: "Post monetary amount does not match the asset service price",
        });
      }
    }
  });

  const result = schema.safeParse(payload);
  const fields = result.success
    ? []
    : [
        ...new Set(
          result.error.issues
            .map((issue) => issue.path.join("."))
            .filter(Boolean),
        ),
      ];

  return { ...result, fields };
}
