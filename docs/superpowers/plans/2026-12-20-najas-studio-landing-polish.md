# Najas Systems Studio Landing Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare the Najas Systems Studio landing page for production, align it with Didier Najas's portfolio, and preserve the existing chat, UTM attribution, and commercial terms.

**Architecture:** Keep the existing static HTML/CSS and JavaScript chat/API architecture. Update the landing markup and responsive styles, reuse the supplied real PNG captures as local project-card assets, and extend focused static-content tests without changing `public/app.js` or `src/server.js`.

**Tech Stack:** HTML, CSS, vanilla JavaScript, Node.js built-in test runner, Express static hosting.

**Spec:** User request in this session for `S:\Repos\agencia-bot-ia\public\index.html` and `public\styles.css`; screenshot source directory provided as `S:\GoogleDrive\Agencia_IA\03_Publicidad_Visual\Assets_Campanas`.

## Global Constraints

- Preserve the chat widget's existing IDs/classes, `public/app.js`, `src/server.js`, and UTM capture behavior.
- Keep all commercial copy and exact price strings: `Najas Systems Studio`, `System.out.println("Najas Systems Studio");`, `$950.000`, `$1.800.000`, `$3.200.000`, Bogotá, `50%/50%`, `30 días de soporte`, and exclusion of domain/hosting/APIs.
- Use the exact CSS palette: `#000000`, `#0B0C08`, `#171A10`, `rgba(212, 162, 76, 0.24)`, `#D4A24C`, `#E7C078`, `#F5EEDB`, and `#B8B09C`.
- Use four local PNGs under `public/assets/`: `demo-panel.png`, `historias-catalogo.png`, `historias-dashboard.png`, and `vetcare-sistema.png`; do not embed the currently broken/empty campaign MP4.
- Keep the chat panel at 16px from both viewport edges on mobile and prevent horizontal page overflow at 360px and wider.
- Include inline `NS>` SVG branding in the header and as a percent-encoded SVG data URI favicon; retain an accessible Spanish name for the brand.
- Keep SEO description, Open Graph title/description/type, and `theme-color="#000000"` in the document head.
- Make the personal portfolio link point to the existing published portfolio URL: `https://didiernajas.github.io/Portafolio-Didier-Najas/index.html`.

## Review Focus

- Missing, mistyped, or untracked screenshots must not leave broken project cards; assert all four requested asset paths exist.
- Long Spanish copy, card tags, and the logo must not introduce horizontal scrolling at 360px; verify rendered width at 360px.
- The mobile chat must preserve equal 16px side margins while remaining usable and not clipped.
- Existing chat IDs/classes and UTM attribution must remain stable; assert the markup hooks and run the existing client/server integration tests.
- Commercial prices/payment/support/exclusion copy and favicon data URI escaping must survive the content and HTML changes; assert required literals and metadata.

---

### Task 1: Add real project captures and responsive project cards

**Files:**
- Create: `public/assets/demo-panel.png` (source: `dashboardGraphics.png`)
- Create: `public/assets/historias-catalogo.png` (source: `catalogProducts.png`)
- Create: `public/assets/historias-dashboard.png` (source: `administrativeCafe.png`)
- Create: `public/assets/vetcare-sistema.png` (source: `administrativePets.png`)
- Modify: `public/index.html`
- Modify: `public/styles.css`
- Test: `test/landing-content.test.js`

**Interfaces:**
- Preserve the existing `.section-shell` layout and chat widget markup.
- Each project card uses a local `<img loading="lazy">`, an accurate descriptive Spanish `alt`, and real stack labels selected from Java, Spring Boot, Node.js, and SQL.

- [x] Copy the four named source PNG captures to the exact `public/assets/` destinations above.
- [x] Add a `Proyectos y sistemas reales` section with four responsive cards and assert each expected image, Spanish alt text, lazy-loading attribute, and stack labels.
- [x] Add focused CSS for project-card grid, image cropping, and card layout without changing chat selectors.
- [x] Run `node --test test/landing-content.test.js`; expect the new project-asset and markup assertions to pass.

### Task 2: Apply portfolio-aligned branding and production metadata

**Files:**
- Modify: `public/index.html`
- Modify: `test/landing-content.test.js`

**Interfaces:**
- Keep the exact brand name and Java signature text.
- Keep the portfolio link and other existing navigation destinations functional.

- [x] Add a minimal inline SVG `NS>` wordmark with ochre strokes and a cream dot to the header; use a percent-encoded inline SVG data URI for the favicon.
- [x] Add/adjust `title`, `meta description`, `og:title`, `og:description`, `og:type="website"`, and `theme-color="#000000"`.
- [x] Replace the placeholder personal-portfolio fragment with the published portfolio URL, opening externally with safe `rel` attributes.
- [x] Extend the static landing test to assert the SVG/favicons, SEO metadata, link destination, and all mandatory commercial copy remain present.
- [x] Run `node --test test/landing-content.test.js`; expect all landing content assertions to pass.

### Task 3: Restyle the landing and verify responsive chat

**Files:**
- Modify: `public/styles.css`
- Test: `test/landing-content.test.js`

**Interfaces:**
- Keep existing layout and chat class/ID selectors consumed by `public/app.js`.
- The existing mobile rule keeps `.chat-panel` at `left: 16px`, `right: 16px`, `width: auto`.

- [x] Replace the current palette variables and dependent accent/border/surface styles with the exact black, charcoal/olive, ochre, and cream values in Global Constraints.
- [x] Restyle the header, hero signature, service cards, project cards, terms, stack, footer, and chat to use the new palette while preserving visible contrast and existing behavior.
- [x] Extend the static CSS test to assert required palette values and mobile chat margins without adding a fixed minimum viewport width.
- [x] Run `node --test test/landing-content.test.js`; expect content and CSS assertions to pass.

### Task 4: Validate production-ready output

**Files:**
- Verify: `public/index.html`, `public/styles.css`, and the four local project images.

- [x] Run `node --check public/app.js`.
- [x] Run `npm test`; all 29 tests passed, including UTM attribution/integration coverage.
- [x] Run `git diff --check`; no whitespace errors.
- [x] Load the landing at 360px, 375px, tablet, and desktop widths; verified zero horizontal overflow, 16px mobile chat margins, all project images loaded, and the existing chat hooks remain present.
