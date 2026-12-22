import { createHash } from "node:crypto";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

function plainText(value, fallback = "Por confirmar") {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value).trim() || fallback;
}

function escapeInline(value) {
  return plainText(value)
    .replace(/\r?\n/g, " ")
    .replace(/[\\`*_{}[\]()#+.!|>~-]/g, "\\$&")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function quoteBlock(value) {
  return String(value)
    .split(/\r?\n/)
    .map((line) => `> ${escapeInline(line)}`)
    .join("\n");
}

function escapeHtml(value) {
  return plainText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatBogotaDate(value) {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const parts = Object.fromEntries(
    dateParts.map(({ type, value: partValue }) => [type, partValue]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isRealValue(value) {
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (typeof value !== "string") {
    return false;
  }
  const normalized = value.trim().toLocaleLowerCase("es-CO");
  return normalized !== "" &&
    normalized !== "por confirmar" &&
    normalized !== "no especificado";
}

export function buildClientFileStem(leadRow, now = new Date()) {
  const lead = leadRow ?? {};
  const slug = String(lead.nombre ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28)
    .replace(/-+$/g, "") || "cliente";
  const identity = lead.session_id || lead.id || lead.contacto || "";
  const code = createHash("sha256")
    .update(String(identity))
    .digest("hex")
    .slice(0, 4)
    .toUpperCase();

  return `${formatBogotaDate(now)}_${slug}_${code}`;
}

export function validateContractReadiness(leadRow) {
  const lead = leadRow ?? {};
  const brief = lead.project_brief ?? {};
  const missingFields = [];

  for (const field of ["nombre", "contacto", "proyecto", "presupuesto_cop"]) {
    if (!isRealValue(lead[field])) {
      missingFields.push(field);
    }
  }
  if (!isRealValue(brief.resumen)) {
    missingFields.push("project_brief.resumen");
  }
  for (const field of ["modulos", "flujos_clave"]) {
    if (
      !Array.isArray(brief[field]) ||
      !brief[field].some((item) => isRealValue(item))
    ) {
      missingFields.push(`project_brief.${field}`);
    }
  }
  if (!isRealValue(brief.plan_demo_50_porciento)) {
    missingFields.push("project_brief.plan_demo_50_porciento");
  }

  return { ready: missingFields.length === 0, missingFields };
}

function htmlList(values) {
  const items = Array.isArray(values)
    ? values
    : values === null || values === undefined || values === ""
      ? []
      : [values];
  if (items.length === 0) {
    return "<li>Por confirmar</li>";
  }
  return items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
}

function formatCop(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: "COP",
      maximumFractionDigits: 0,
    }).format(value);
  }
  const amount = plainText(value);
  if (amount === "Por confirmar") {
    return amount;
  }
  return /\bCOP\b/i.test(amount) ? amount : `${amount} COP`;
}

function getMessageText(message) {
  const content = message?.content;
  let text;
  if (typeof content === "string") {
    text = content;
  } else if (!Array.isArray(content)) {
    text = plainText(content, "");
  } else {
    text = content
      .filter((block) => block?.type === "text")
      .map((block) => String(block.text ?? ""))
      .join("\n");
  }
  if (message?.role === "assistant") {
    return text
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith("PROJECT_BRIEF:"))
      .join("\n");
  }
  return text;
}

function getConversation(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return "No hay mensajes de chat disponibles.";
  }
  return messages
    .slice(-12)
    .map(
      (message) =>
        `- **${escapeInline(message?.role || "mensaje")}:** ${escapeInline(
          getMessageText(message),
        )}`,
    )
    .join("\n");
}

export function buildCopilotSpecMarkdown(leadRow, messages) {
  const lead = leadRow ?? {};
  const projectName = plainText(lead.proyecto);
  const brief = lead.project_brief ?? {};
  const visualFindings =
    lead.project_brief === null || lead.project_brief === undefined
      ? "No se recibio analisis visual de imagenes."
      : JSON.stringify(lead.project_brief, null, 2);
  const briefFields = [
    ["resumen", "Resumen"],
    ["tipo_servicio", "Tipo de servicio"],
    ["stack_sugerido", "Stack sugerido"],
    ["arquitectura_despliegue", "Arquitectura de despliegue"],
    ["usuarios", "Usuarios"],
    ["modulos", "Modulos"],
    ["flujos_clave", "Flujos clave"],
    ["recomendaciones_dadas", "Recomendaciones dadas"],
    ["hallazgos_visuales", "Hallazgos visuales"],
    ["entidades_datos", "Entidades de datos"],
    ["integraciones", "Integraciones"],
    ["restricciones_no_funcionales", "Restricciones no funcionales"],
    ["dudas_abiertas", "Dudas abiertas"],
    ["criterios_aceptacion", "Criterios de aceptacion"],
  ];
  const technicalDetails = briefFields
    .map(
      ([key, label]) =>
        `### ${label}\n\n${escapeInline(brief?.[key])}`,
    )
    .join("\n\n");
  const budget =
    lead.presupuesto_cop === null || lead.presupuesto_cop === undefined
      ? "Por confirmar"
      : `${escapeInline(lead.presupuesto_cop)}${typeof lead.presupuesto_cop === "number" ? " COP" : ""}`;
  const plan_demo_50_porciento = [
    "**Cerrar el alcance de la demo:** confirmar con el cliente el flujo principal, los modulos incluidos y sus criterios de aceptacion; registrar por escrito cualquier exclusion o dato pendiente antes de desarrollar.",
    "**Preparar el MVP:** crear la estructura minima del proyecto, configurar el entorno sin incluir secretos en el codigo y validar las dependencias e integraciones acordadas.",
    "**Construir el recorrido principal:** implementar la interfaz, las reglas de negocio, persistencia e integraciones acordadas para completar de punta a punta el flujo priorizado; usar datos de prueba si un servicio externo no esta habilitado.",
    "**Verificar la demo:** agregar y ejecutar pruebas del recorrido principal, revisar errores y comprobar cada criterio de aceptacion del Hito 1.",
    "**Presentar el Hito 1 Demo 50%:** preparar una version funcional en el entorno acordado, demostrar el recorrido principal y registrar observaciones del cliente como cambios o tareas dentro del alcance.",
    "**Completar el Hito 2 Entrega Final 50%:** resolver los ajustes acordados, completar validaciones y pruebas, preparar la documentacion tecnica y desplegar la version final en el entorno definido.",
    "**Validar la entrega:** demostrar los criterios de aceptacion finales, entregar codigo fuente e instrucciones y registrar cualquier pendiente o exclusion identificada.",
  ];

  return `# Especificacion de proyecto

> Documento inicial para planificar e implementar con Copilot Fusion. Confirmar los puntos abiertos antes de comprometer alcance, tiempos o costos.

## Resumen del cliente y atribucion UTM

**Ficha del cliente y atribucion UTM**

- **Nombre:** ${escapeInline(lead.nombre)}
- **Contacto:** ${escapeInline(lead.contacto)}
- **Proyecto:** ${escapeInline(projectName)}
- **Presupuesto indicado (COP):** ${budget}
- **Session ID:** ${escapeInline(lead.session_id)}
- **UTM source:** ${escapeInline(lead.utm_source)}
- **UTM medium:** ${escapeInline(lead.utm_medium)}
- **UTM campaign:** ${escapeInline(lead.utm_campaign)}
- **attachments_count:** ${escapeInline(lead.attachments_count ?? 0)}

## Historial resumido de la conversacion

Se incluyen como maximo los 12 mensajes mas recientes disponibles:

${getConversation(messages)}

## Arquitectura y levantamiento tecnico

Los siguientes datos provienen del brief del proyecto; confirmar los valores pendientes con el cliente.

${technicalDetails}

## Hallazgos visuales de las imagenes adjuntas

${quoteBlock(visualFindings)}

- Las observaciones visuales son referencias de diseno; no confirman por si solas reglas funcionales o requisitos de accesibilidad.

## Arquitectura sugerida

Tomar el stack y despliegue indicados arriba como propuesta inicial. Confirmar integraciones, volumen, seguridad y operacion antes de elegir la arquitectura final.

- **Java Spring Boot + SQL** para una API estructurada, con validacion de dominio y persistencia relacional.
- **Node.js + SQL** para una API JavaScript/TypeScript con persistencia relacional.
- Mantener la base de datos como fuente de verdad; guardar metadatos de archivos y usar almacenamiento de objetos para binarios si se requieren adjuntos persistentes.
- Definir autenticacion, autorizacion, despliegue y observabilidad al confirmar usuarios y datos sensibles.

## Entidades y tablas propuestas

Propuesta inicial, sujeta al alcance funcional y a las entidades listadas en el brief:

| Entidad / tabla | Proposito | Campos iniciales sugeridos |
| --- | --- | --- |
| \`projects\` | Proyecto y estado del trabajo | id, name, description, status, created_at, updated_at |
| \`project_requirements\` | Requisitos y criterios acordados | id, project_id, title, detail, acceptance_criteria |
| \`reference_attachments\` | Metadatos de referencias, nunca base64 en filas de chat | id, project_id, storage_key, mime_type, created_at |
| \`users\` (opcional) | Usuarios y acceso si el producto los requiere | id, name, email, role |

## Endpoints iniciales

- \`POST /api/projects\` — crear un proyecto y validar los campos requeridos.
- \`GET /api/projects/:id\` — consultar resumen, estado y requisitos del proyecto.
- \`PATCH /api/projects/:id\` — actualizar campos permitidos y registrar cambios.
- \`POST /api/projects/:id/attachments\` — registrar una referencia usando almacenamiento de objetos, si los adjuntos forman parte del alcance.
- \`GET /api/projects/:id/attachments\` — listar metadatos de referencias autorizadas.

## Criterios de aceptacion verificables

1. Los flujos y criterios del brief confirmados con el cliente se implementan y se pueden completar en pruebas de extremo a extremo.
2. Los endpoints validan entradas; los casos validos persisten y se recuperan, y las entradas invalidas responden con errores 4xx.
3. Las entidades mantienen las relaciones e invariantes acordadas y cuentan con pruebas de persistencia.
4. Los adjuntos, si se incluyen, se almacenan fuera de la base de datos como binarios y su acceso se valida.
5. Las pruebas automatizadas definidas para la entrega pasan en CI o en el comando documentado del repositorio.
6. El cliente valida la interfaz, el alcance y las exclusiones antes de aprobar la entrega.

## Flujo de trabajo (Hito 1 Demo 50% -> Hito 2 Entrega Final 50%)

${plan_demo_50_porciento.map((step, index) => `${index + 1}. ${step}`).join("\n")}

## Dudas abiertas para confirmar con el cliente

- Quienes usaran el producto y que roles o permisos necesitan?
- Cual es el flujo principal que debe quedar resuelto en la primera version?
- Que datos, catalogos o sistemas externos se deben integrar?
- Se requiere inicio de sesion, reportes, notificaciones o carga persistente de archivos?
- Que plataforma de despliegue, volumen esperado y requisitos de respaldo aplican?
- Que presupuesto, fecha objetivo y entregables se aprobaran formalmente?

## Prompt ejecutable para Copilot Fusion

\`\`\`text
Actua como Copilot Fusion y usa este documento como especificacion de trabajo. Lee primero el repositorio y sus instrucciones; resume la arquitectura, estructura de carpetas, convenciones y pruebas existentes antes de proponer cambios. Implementa unicamente los modulos, flujos y criterios confirmados; identifica como preguntas cualquier dato "Por confirmar" y no inventes decisiones de negocio.

Organiza el trabajo en cambios pequenos que respeten la estructura existente: separa responsabilidades entre interfaz, logica de negocio, persistencia e integraciones siguiendo los patrones ya presentes, sin crear capas o dependencias innecesarias. Valida entradas en los limites del sistema, controla errores de forma explicita y protege credenciales, datos personales y archivos. No guardes secretos ni contenido base64 en codigo, logs o documentacion.

Agrega pruebas unitarias para reglas y validaciones y pruebas de integracion para flujos, persistencia e integraciones acordadas. Verifica criterios de aceptacion con casos validos y casos invalidos, ejecuta las pruebas y comprobaciones relevantes del repositorio, y reporta archivos cambiados, comandos ejecutados, resultados y dudas pendientes. No declares terminado un requisito que no tenga una verificacion correspondiente.
\`\`\`

`;
}

export function buildProposalHtml(leadRow, fileStem = "Sin código") {
  const lead = leadRow ?? {};
  const brief = lead.project_brief ?? {};
  const projectName = escapeHtml(lead.proyecto);
  const clientName = escapeHtml(lead.nombre);
  const contact = escapeHtml(lead.contacto);
  const summary = escapeHtml(brief.resumen);
  const investment = escapeHtml(formatCop(lead.presupuesto_cop));
  const proposalDate = formatBogotaDate(new Date());
  const safeFileStem = escapeHtml(fileStem);

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Contrato de Prestación de Servicios de Desarrollo de Software y Propuesta Formal</title>
  <style>
    @page { size: A4; margin: 15mm; background: #000000; }
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #000000;
      color: #F5EEDB;
      font: 11pt/1.55 Arial, Helvetica, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      padding: 22px 24px;
      border-bottom: 2px solid #D4A24C;
      background: #000000;
    }
    .brand { display: block; width: 104px; height: 48px; }
    .studio { text-align: right; }
    .studio strong { display: block; color: #F5EEDB; font-size: 17pt; }
    .studio span { color: #D4A24C; }
    main { padding: 24px 0; }
    h1, h2, h3 { margin: 0 0 12px; line-height: 1.2; }
    h1 { color: #F5EEDB; font-size: 24pt; }
    h2 { color: #D4A24C; font-size: 15pt; }
    h3 { color: #F5EEDB; font-size: 12pt; }
    p { margin: 0 0 10px; }
    .intro { margin-bottom: 20px; }
    .eyebrow { color: #D4A24C; font-size: 9pt; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; }
    .card {
      margin: 14px 0;
      padding: 18px 20px;
      border: 1px solid #D4A24C;
      border-radius: 8px;
      background: #000000;
      color: #F5EEDB;
      break-inside: avoid;
    }
    .card p:last-child, .card ul:last-child { margin-bottom: 0; }
    .client-grid, .milestone-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 20px; }
    .label { display: block; color: #D4A24C; font-size: 9pt; font-weight: 700; }
    .value { overflow-wrap: anywhere; }
    ul { margin: 8px 0 0; padding-left: 20px; }
    li { margin: 4px 0; }
    .milestone { padding-top: 14px; border-top: 1px solid #D4A24C; }
    .price { color: #D4A24C; font-size: 22pt; font-weight: 700; }
    .notice { border-left: 4px solid #D4A24C; }
    footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #D4A24C; color: #F5EEDB; font-size: 9pt; }
  </style>
</head>
<body>
  <header>
    <svg class="brand" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 104 48" role="img" aria-label="Najas Systems Studio">
      <text x="2" y="36" fill="#D4A24C" font-family="Arial, Helvetica, sans-serif" font-size="32" font-weight="700">NS&gt;</text>
      <circle cx="91" cy="32" r="4" fill="#F5EEDB"/>
    </svg>
    <div class="studio">
      <strong>Najas Systems Studio</strong>
      <span>Bogotá, Colombia</span>
      <span>Código único: ${safeFileStem}</span>
      <span>Fecha: ${proposalDate}</span>
    </div>
  </header>
  <main>
    <section class="intro">
      <p class="eyebrow">Contrato de Prestación de Servicios de Desarrollo de Software y Propuesta Formal</p>
      <h1>Contrato de Prestación de Servicios de Desarrollo de Software y Propuesta Formal</h1>
      <h2>${projectName}</h2>
      <p>Propuesta de desarrollo de MVP preparada para revisión y aprobación de las partes.</p>
    </section>

    <section class="card" aria-labelledby="client-heading">
      <h2 id="client-heading">Datos del cliente</h2>
      <div class="client-grid">
        <div><span class="label">Cliente</span><span class="value">${clientName}</span></div>
        <div><span class="label">Contacto</span><span class="value">${contact}</span></div>
        <div><span class="label">Proyecto</span><span class="value">${projectName}</span></div>
        <div><span class="label">Prestador</span><span class="value">Najas Systems Studio — Bogotá, Colombia</span></div>
      </div>
    </section>

    <section class="card" aria-labelledby="scope-heading">
      <h2 id="scope-heading">Resumen del alcance acordado</h2>
      <p>${summary}</p>
      <h3>Componentes y criterios incluidos</h3>
      <ul>${htmlList(brief.modulos)}</ul>
      <ul>${htmlList(brief.flujos_clave)}</ul>
      <ul>${htmlList(brief.integraciones)}</ul>
      <ul>${htmlList(brief.criterios_aceptacion)}</ul>
    </section>

    <section class="card" aria-labelledby="schedule-heading">
      <h2 id="schedule-heading">Cronograma y pagos por hitos</h2>
      <div class="milestone-grid">
        <div class="milestone">
          <h3>Hito 1 — Demo funcional · 50%</h3>
          <p>Anticipo del 50% de la inversión para iniciar el trabajo. Se construye y presenta una demo funcional del flujo principal y del alcance acordado.</p>
          <p>La revisión de la demo y la validación de los criterios acordados habilitan el avance al siguiente hito.</p>
        </div>
        <div class="milestone">
          <h3>Hito 2 — Entrega final y despliegue · 50%</h3>
          <p>El 50% restante se paga contra la entrega final, las pruebas acordadas y el despliegue en el entorno definido con el cliente.</p>
          <p>Se entregan el código fuente y las instrucciones básicas de configuración y uso.</p>
        </div>
      </div>
    </section>

    <section class="card" aria-labelledby="investment-heading">
      <h2 id="investment-heading">Inversión</h2>
      <p class="price">${investment}</p>
      <p>Valor de referencia en pesos colombianos (COP), sujeto a confirmación en la aprobación comercial.</p>
      <p><strong>Medios de pago en Colombia:</strong> transferencia bancaria, Nequi, Daviplata, Bre-B y PSE.</p>
    </section>

    <section class="card notice" aria-labelledby="exclusions-heading">
      <h2 id="exclusions-heading">Exclusiones y costos a cargo del cliente</h2>
      <p>El dominio, hosting, servidores e infraestructura, y el consumo de APIs o servicios de terceros no están incluidos en la inversión y serán contratados y pagados directamente por el cliente.</p>
      <p>También se excluyen funcionalidades, integraciones o cambios que no estén descritos en el alcance aprobado por escrito.</p>
    </section>

    <section class="card" aria-labelledby="terms-heading">
      <h2 id="terms-heading">Condiciones del servicio</h2>
      <h3>Propiedad intelectual y derechos patrimoniales</h3>
      <p>La cesión de los derechos patrimoniales sobre los entregables desarrollados específicamente para el proyecto se hará efectiva una vez recibido el pago total de la inversión. Los materiales y herramientas preexistentes de cada parte conservan su titularidad.</p>
      <h3>Confidencialidad</h3>
      <p>Las partes mantendrán reservada la información no pública recibida para ejecutar el proyecto y la usarán únicamente para ese fin, salvo autorización escrita o deber legal aplicable.</p>
      <h3>Soporte correctivo</h3>
      <p>Se incluyen 30 días calendario de soporte desde la entrega para corregir bugs reproducibles atribuibles a los entregables y dentro del alcance aprobado. Nuevas funcionalidades y fallas de servicios de terceros se cotizan por separado.</p>
      <h3>Aprobación</h3>
      <p>Este documento es una propuesta comercial y contrato de referencia sujeto a aprobación expresa de ambas partes. Cualquier cambio de alcance, plazo o valor debe acordarse por escrito.</p>
    </section>

    <section class="card" aria-labelledby="signatures-heading">
      <h2 id="signatures-heading">Firmas</h2>
      <div class="milestone-grid">
        <div class="milestone">
          <p>Por Najas Systems Studio</p>
          <p>Nombre: ______________________________</p>
          <p>Firma: ________________________________</p>
          <p>Fecha: ________________________________</p>
        </div>
        <div class="milestone">
          <p>Por el cliente: ${clientName}</p>
          <p>Firma: ________________________________</p>
          <p>Identificación: ________________________</p>
          <p>Fecha: ________________________________</p>
        </div>
      </div>
    </section>

    <footer>Najas Systems Studio · Bogotá, Colombia</footer>
  </main>
</body>
</html>`;
}

export function buildProposalContractHtml(leadRow, fileStem) {
  return buildProposalHtml(leadRow, fileStem);
}

function contractText(value, fallback = "Por confirmar") {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value).trim() || fallback;
}

function contractList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => contractText(item, ""))
    .filter(Boolean);
}

function contractParagraph(text, options = {}) {
  const { run = {}, ...paragraphOptions } = options;
  return new Paragraph({
    spacing: { after: 100 },
    ...paragraphOptions,
    children: [
      new TextRun({
        text: contractText(text),
        font: "Aptos",
        ...run,
      }),
    ],
  });
}

function contractHeading(text, level = HeadingLevel.HEADING_1) {
  return new Paragraph({
    heading: level,
    spacing: { before: 240, after: 120 },
    children: [
      new TextRun({
        text,
        bold: true,
        color: "D4A24C",
        font: "Aptos Display",
        size: level === HeadingLevel.HEADING_1 ? 30 : 24,
      }),
    ],
  });
}

function contractBulletList(items) {
  const values = contractList(items);
  if (values.length === 0) {
    return [contractParagraph("Por confirmar")];
  }
  return values.map(
    (text) =>
      new Paragraph({
        text,
        bullet: { indent: 360 },
        spacing: { after: 80 },
      }),
  );
}

function contractCell(text, { fill, color, bold = false, width = 4680 } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    ...(fill
      ? { shading: { type: ShadingType.CLEAR, fill } }
      : {}),
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text: contractText(text),
            font: "Aptos",
            color,
            bold,
          }),
        ],
      }),
    ],
  });
}

function contractTable(rows, columnWidths = [4680, 4680]) {
  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths,
    rows: rows.map(
      (row) =>
        new TableRow({
          children: row.map((cell) =>
            typeof cell === "string" ? contractCell(cell) : cell,
          ),
        }),
    ),
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: "D4A24C" },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: "D4A24C" },
      left: { style: BorderStyle.SINGLE, size: 4, color: "D4A24C" },
      right: { style: BorderStyle.SINGLE, size: 4, color: "D4A24C" },
      insideHorizontal: {
        style: BorderStyle.SINGLE,
        size: 2,
        color: "D8D2C4",
      },
      insideVertical: {
        style: BorderStyle.SINGLE,
        size: 2,
        color: "D8D2C4",
      },
    },
  });
}

function contractExternalText(values) {
  const items = contractList(values);
  return items.length > 0 ? items.join(", ") : "Ninguno";
}

export async function buildProposalContractDocxBuffer(leadRow, fileStem) {
  const lead = leadRow ?? {};
  const brief = lead.project_brief ?? {};
  const externalServices = brief.servicios_externos ?? {};
  const includedServices = contractList(externalServices.incluidos);
  const clientServices = contractList(externalServices.por_cuenta_cliente);
  const developmentCost = contractText(brief.inversion_desarrollo_cop);
  const externalCost = contractText(
    externalServices.costo_externo_estimado_cop,
    "No especificado",
  );
  const estimatedTotal = contractText(
    externalServices.total_con_externos_cop,
  );
  const clientName = contractText(lead.nombre);
  const contact = contractText(lead.contacto);
  const projectName = contractText(lead.proyecto);
  const proposalDate = formatBogotaDate(new Date());
  const borderlessDarkCell = (children, width) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, fill: "0B0C08" },
      children,
    });

  const children = [
    new Table({
      width: { size: 9360, type: WidthType.DXA },
      columnWidths: [2600, 6760],
      rows: [
        new TableRow({
          children: [
            borderlessDarkCell(
              [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: "NS>",
                      bold: true,
                      color: "D4A24C",
                      font: "Aptos Display",
                      size: 42,
                    }),
                  ],
                }),
              ],
              2600,
            ),
            borderlessDarkCell(
              [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({
                      text: "NAJAS SYSTEMS STUDIO",
                      bold: true,
                      color: "F5EEDB",
                      font: "Aptos Display",
                      size: 30,
                    }),
                  ],
                }),
              ],
              6760,
            ),
          ],
        }),
      ],
      borders: {
        top: { style: BorderStyle.NIL, size: 0, color: "0B0C08" },
        bottom: { style: BorderStyle.NIL, size: 0, color: "0B0C08" },
        left: { style: BorderStyle.NIL, size: 0, color: "0B0C08" },
        right: { style: BorderStyle.NIL, size: 0, color: "0B0C08" },
        insideHorizontal: {
          style: BorderStyle.NIL,
          size: 0,
          color: "0B0C08",
        },
        insideVertical: {
          style: BorderStyle.NIL,
          size: 0,
          color: "0B0C08",
        },
      },
    }),
    contractParagraph(
      "Bogotá, Colombia · Desarrollo de Software a Medida",
      { alignment: AlignmentType.CENTER },
    ),
    contractParagraph(`Código único: ${fileStem}`, {
      alignment: AlignmentType.CENTER,
    }),
    contractParagraph(`Fecha en Bogotá: ${proposalDate}`, {
      alignment: AlignmentType.CENTER,
    }),
    contractHeading("Contrato de Prestación de Servicios y Propuesta Formal"),
    contractHeading("Identificación de las Partes", HeadingLevel.HEADING_2),
    contractTable([
      ["Parte", "Identificación"],
      ["Prestador", "Najas Systems Studio · Bogotá, Colombia"],
      ["Cliente", clientName],
      ["Contacto del cliente", contact],
      ["Proyecto", projectName],
    ]),
    contractHeading("Objeto y Alcance Personalizado", HeadingLevel.HEADING_2),
    contractParagraph(brief.resumen),
    contractHeading("Módulos", HeadingLevel.HEADING_3),
    ...contractBulletList(brief.modulos),
    contractHeading("Flujos clave", HeadingLevel.HEADING_3),
    ...contractBulletList(brief.flujos_clave),
  ];

  const visualFindings = contractList(brief.hallazgos_visuales);
  if (visualFindings.length > 0) {
    children.push(
      contractHeading("Hallazgos visuales", HeadingLevel.HEADING_3),
      ...contractBulletList(visualFindings),
    );
  }

  children.push(
    contractHeading(
      "Inversión y Esquema de Pago (50% / 50%)",
      HeadingLevel.HEADING_2,
    ),
    contractTable([
      ["Concepto", "Valor estimado en COP"],
      ["Tarifa de desarrollo", developmentCost],
      [
        "Servicios externos incluidos en la cotización",
        includedServices.length > 0
          ? `${includedServices.join(", ")} · ${externalCost}`
          : "Ninguno",
      ],
      [
        "Total estimado en COP",
        estimatedTotal,
      ],
      [
        "Hito 1: 50% Anticipo (Inicio y Demo Funcional)",
        "Anticipo del 50% del total estimado para iniciar el proyecto y construir la demo funcional.",
      ],
      [
        "Hito 2: 50% Contra Entrega Final",
        "50% restante del total estimado contra entrega final.",
      ],
    ]),
    contractParagraph(
      "Medios de pago en Colombia: transferencia bancaria, Nequi, Daviplata, Bre-B y PSE.",
    ),
    contractHeading("Servicios Externos", HeadingLevel.HEADING_2),
    contractParagraph(
      `Incluidos en la cotización: ${contractExternalText(includedServices)}. Estimado externo informado: ${externalCost}.`,
    ),
    contractParagraph(
      `Por cuenta del cliente: ${contractExternalText(clientServices)}. El cliente los contratará y pagará directamente a los proveedores correspondientes.`,
    ),
    contractParagraph(
      "Cualquier servicio externo no identificado expresamente como incluido queda por cuenta del cliente y requiere confirmación de su costo antes de contratarlo.",
    ),
    contractHeading("Propiedad Intelectual", HeadingLevel.HEADING_2),
    contractParagraph(
      "La propiedad intelectual patrimonial de los entregables desarrollados específicamente para este proyecto se cederá al cliente una vez se complete el 100% del pago. Los materiales y herramientas preexistentes de cada parte conservan su titularidad.",
    ),
    contractHeading("Confidencialidad", HeadingLevel.HEADING_2),
    contractParagraph(
      "Las partes mantendrán reservada la información no pública recibida para ejecutar el proyecto y la usarán únicamente para ese fin, salvo autorización escrita o deber legal aplicable.",
    ),
    contractHeading("Garantía y Soporte Correctivo", HeadingLevel.HEADING_2),
    contractParagraph(
      "Se incluyen 30 días calendario de soporte correctivo para bugs reproducibles atribuibles al desarrollo entregado y dentro del alcance aprobado. Los cambios de alcance y nuevas funcionalidades se cotizan por separado.",
    ),
    contractHeading("Firmas de Aceptación", HeadingLevel.HEADING_2),
    contractTable([
      ["Por Najas Systems Studio", "Por el cliente"],
      ["Nombre: __________________________", `Nombre: ${clientName}`],
      ["Firma: ____________________________", "Firma: ____________________________"],
      ["Fecha: ____________________________", "Fecha: ____________________________"],
    ]),
  );

  const document = new Document({
    creator: "Najas Systems Studio",
    title: `Contrato de desarrollo de software - ${projectName}`,
    subject: `Propuesta personalizada ${fileStem}`,
    styles: {
      default: {
        document: {
          run: { font: "Aptos", size: 22, color: "0B0C08" },
          paragraph: { spacing: { after: 100 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 850, bottom: 720, left: 850 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(document);
}
