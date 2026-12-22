import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const indexPath = fileURLToPath(new URL("../public/index.html", import.meta.url));
const stylesPath = fileURLToPath(
  new URL("../public/styles.css", import.meta.url),
);
const projectAssets = [
  {
    src: "./assets/demo-panel.png",
    alt: "Panel demostrativo de analítica con gráficos de actividad y distribución por categoría.",
  },
  {
    src: "./assets/historias-catalogo.png",
    alt: "Catálogo de café con tarjetas de productos, imágenes y navegación de tienda.",
  },
  {
    src: "./assets/historias-dashboard.png",
    alt: "Panel administrativo de Historias de Café con indicadores, actividad reciente y productos destacados; valores de demostración.",
  },
  {
    src: "./assets/vetcare-sistema.png",
    alt: "Panel de gestión veterinaria VetCare con navegación lateral y datos de mascotas anonimizados.",
  },
];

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
    "50%/50%",
    "50% anticipo / 50% contra entrega.",
    "Nequi",
    "Daviplata",
    "Bre-B",
    "PSE",
    "30 días de soporte",
    "No incluye dominio, hosting, servidores en la nube ni consumo de APIs de IA.",
    "Spring Boot",
    "PostgreSQL",
    "Supabase",
    'href="https://didiernajas.github.io/Portafolio-Didier-Najas/index.html"',
  ]) {
    assert.ok(html.includes(requiredText), `landing should include ${requiredText}`);
  }
});

test("landing includes production metadata, accessible branding, and a safe portfolio link", () => {
  const html = readFileSync(indexPath, "utf8");

  for (const [pattern, description] of [
    [/<meta\s+name="description"/, "SEO description"],
    [/<meta\s+property="og:title"/, "Open Graph title"],
    [/<meta\s+property="og:description"/, "Open Graph description"],
    [/<meta\s+property="og:type"\s+content="website"/, "Open Graph type"],
    [/<meta\s+name="theme-color"\s+content="#000000"/, "black theme color"],
    [/<link\s+rel="icon"\s+type="image\/jpeg"\s+href="\.\/assets\/brand-owl\.jpg"/, "local owl favicon"],
    [/aria-label="Najas Systems Studio, inicio"/, "accessible brand name"],
    [/target="_blank"\s+rel="noopener noreferrer"/, "safe external portfolio link"],
  ]) {
    assert.match(html, pattern, `landing should include ${description}`);
  }

  assert.match(html, /<img\s+class="brand-mark"\s+src="\.\/assets\/navbar-mark\.jpg"\s+alt=""\s+aria-hidden="true"\s*\/>/);
  assert.match(html, /<span class="chat-launcher-icon" aria-hidden="true">[\s\S]*?\.\/assets\/chat-owl\.jpg/);
  assert.match(html, /<span class="chat-agent-avatar" aria-hidden="true">[\s\S]*?\.\/assets\/chat-owl\.jpg/);
  const owlAssetPath = fileURLToPath(
    new URL("../public/assets/brand-owl.jpg", import.meta.url),
  );
  assert.ok(existsSync(owlAssetPath), "brand-owl.jpg should be served locally");
  assert.deepEqual(
    readFileSync(owlAssetPath).subarray(0, 2),
    Buffer.from([0xff, 0xd8]),
  );
  for (const assetName of ["chat-owl.jpg", "navbar-mark.jpg"]) {
    const assetPath = fileURLToPath(
      new URL(`../public/assets/${assetName}`, import.meta.url),
    );
    assert.deepEqual(
      readFileSync(assetPath).subarray(0, 3),
      Buffer.from([0xff, 0xd8, 0xff]),
    );
  }
  assert.doesNotMatch(html, /href="#portafolio"/);
});

test("project cards use local images, descriptive Spanish alt text, lazy loading, and supported stacks", () => {
  const html = readFileSync(indexPath, "utf8");
  const cards = [...html.matchAll(/<article class="project-card">([\s\S]*?)<\/article>/g)];
  const stackLabels = new Set(["Java", "Spring Boot", "Node.js", "SQL"]);

  assert.equal(cards.length, projectAssets.length, "landing should have four project cards");

  for (const [index, { src, alt }] of projectAssets.entries()) {
    const assetPath = fileURLToPath(
      new URL(`../public/${src.slice(2)}`, import.meta.url),
    );
    const card = cards[index][1];
    assert.ok(existsSync(assetPath), `${src} should exist`);
    assert.match(card, new RegExp(`<img\\b[^>]*src="${src.replaceAll(".", "\\.")}"`));
    assert.ok(card.includes(`alt="${alt}"`), `${src} should have descriptive Spanish alt text`);
    assert.match(card, /loading="lazy"/);

    const labels = [...card.matchAll(/<li>([^<]+)<\/li>/g)].map((match) => match[1]);
    assert.ok(labels.length > 0, `${src} should include stack chips`);
    for (const label of labels) {
      assert.ok(stackLabels.has(label), `${src} should use a supported stack label: ${label}`);
    }
  }

  for (const label of stackLabels) {
    assert.ok(html.includes(`<li>${label}</li>`), `projects should include the ${label} stack chip`);
  }
  assert.match(html, /Proyectos y sistemas reales/);
});

test("landing keeps chat widget selectors and data-open-chat hooks intact", () => {
  const html = readFileSync(indexPath, "utf8");
  const selectors = [
    'id="chat-toggle"',
    'id="chat-panel"',
    'id="chat-close"',
    'id="new-conversation"',
    'id="chat-messages"',
    'id="chat-status"',
    'id="lead-notice"',
    'id="chat-form"',
    'id="chat-input"',
    'id="chat-images"',
    'id="chat-attachments"',
    'id="chat-attach"',
    'id="chat-send"',
    'class="chat-launcher"',
    'class="chat-launcher-icon"',
    'class="chat-panel"',
    'class="chat-header"',
    'class="chat-agent"',
    'class="chat-agent-avatar"',
    'class="status-dot"',
    'class="chat-header-actions"',
    'class="chat-header-button"',
    'class="chat-intro"',
    'class="quick-questions"',
    'class="chat-messages"',
    'class="chat-message chat-message--assistant"',
    'class="chat-status"',
    'class="lead-notice"',
    'class="chat-form"',
    'class="visually-hidden"',
    'class="chat-send"',
    'class="chat-footnote"',
    "data-open-chat",
    "data-quick-question",
  ];

  for (const selector of selectors) {
    assert.ok(html.includes(selector), `chat markup should retain ${selector}`);
  }
  assert.match(
    html,
    /id="chat-images"[\s\S]*?accept="image\/png,image\/jpeg,image\/webp"[\s\S]*?multiple/,
  );
  assert.equal((html.match(/data-open-chat/g) ?? []).length, 7);
});

test("landing styles support responsive layouts and distinct signature and price typography", () => {
  assert.ok(existsSync(stylesPath), "public/styles.css should exist");
  const css = readFileSync(stylesPath, "utf8");

  for (const paletteColor of [
    "#000000",
    "#0B0C08",
    "#171A10",
    "rgba(212, 162, 76, 0.24)",
    "#D4A24C",
    "#E7C078",
    "#F5EEDB",
    "#B8B09C",
  ]) {
    assert.ok(css.includes(paletteColor), `styles should include ${paletteColor}`);
  }

  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
  assert.match(css, /\.project-grid\s*\{[^}]*grid-template-columns:/s);
  assert.match(css, /\.project-image\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/s);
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
  assert.match(
    css,
    /@media\s*\(max-width:\s*520px\)[\s\S]*?\.chat-panel\s*\{[^}]*right:\s*calc\(16px\s*-\s*\(100vw\s*-\s*100%\)\);/s,
    "mobile chat should keep 16px viewport margins when classic scrollbars are present",
  );
});
