import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const indexPath = fileURLToPath(new URL("../public/index.html", import.meta.url));
const stylesPath = fileURLToPath(
  new URL("../public/styles.css", import.meta.url),
);

test("landing contains the requested studio, service, and commercial details", () => {
  assert.ok(existsSync(indexPath), "public/index.html should exist");
  const html = readFileSync(indexPath, "utf8");

  for (const requiredText of [
    "Najas Systems Studio",
    'System.out.println("Najas Systems Studio");',
    'href="./styles.css"',
    'src="./app.js"',
    "Bogotá, Colombia",
    "atención presencial local",
    "remoto a nivel nacional e internacional",
    "$950.000 COP",
    "1 a 2 semanas",
    "$3.200.000 COP",
    "3 a 8 semanas",
    "$1.800.000 COP",
    "1 a 3 semanas",
    "50%",
    "Nequi",
    "Daviplata",
    "Bre-B",
    "PSE",
    "30 días calendario",
    "Spring Boot",
    "PostgreSQL",
    "Supabase",
    'href="#portafolio"',
  ]) {
    assert.ok(html.includes(requiredText), `landing should include ${requiredText}`);
  }
});

test("landing styles support responsive layouts and distinct signature and price typography", () => {
  assert.ok(existsSync(stylesPath), "public/styles.css should exist");
  const css = readFileSync(stylesPath, "utf8");

  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
  assert.match(css, /\.signature[\s\S]*?font-family:\s*var\(--font-mono\)/);
  assert.match(css, /\.price[\s\S]*?font-family:\s*var\(--font-mono\)/);
  assert.doesNotMatch(
    css,
    /(?:html|body)\s*\{[^}]*min-width:\s*360px/s,
    "page width should adapt to the viewport even with classic scrollbars",
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*520px\)[\s\S]*?\.chat-panel\s*\{[^}]*left:\s*16px;[^}]*right:\s*16px;[^}]*width:\s*auto;/s,
    "mobile chat should keep equal side margins",
  );
});
