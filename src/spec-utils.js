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
  const brief =
    lead.project_brief === null || lead.project_brief === undefined
      ? "No se recibio analisis visual de imagenes."
      : JSON.stringify(lead.project_brief, null, 2);

  return `# Especificacion de proyecto

> Documento inicial para planificar e implementar con Copilot Fusion. Confirmar los puntos abiertos antes de comprometer alcance, tiempos o costos.

## Resumen del cliente y atribucion UTM

- **Cliente:** ${escapeInline(lead.nombre)}
- **Contacto:** ${escapeInline(lead.contacto)}
- **Proyecto:** ${escapeInline(projectName)}
- **Presupuesto indicado:** ${escapeInline(lead.presupuesto_cop)}
- **Session ID:** ${escapeInline(lead.session_id)}
- **UTM source:** ${escapeInline(lead.utm_source)}
- **UTM medium:** ${escapeInline(lead.utm_medium)}
- **UTM campaign:** ${escapeInline(lead.utm_campaign)}

### Contexto de la conversacion

${getConversation(messages)}

## Alcance y exclusiones comerciales

### Alcance inicial

- Entender y documentar los flujos principales de **${escapeInline(projectName)}**.
- Definir una primera entrega funcional con interfaz, reglas de negocio, persistencia y pruebas acordadas con el cliente.
- Delimitar integraciones, roles y datos despues de resolver las dudas abiertas.

### Excluye la tarifa de desarrollo, salvo acuerdo escrito

- Dominio, hosting, servidores e infraestructura en la nube.
- Consumo de APIs de inteligencia artificial y otros servicios de terceros.
- Funcionalidades, integraciones o soporte que no esten expresamente incluidos en el alcance aprobado.
- Condiciones comerciales de referencia: pago 50% anticipo / 50% contra entrega y 30 dias calendario de soporte correctivo sobre lo entregado.

## Hallazgos visuales de las imagenes adjuntas

${quoteBlock(brief)}

- **Cantidad de adjuntos registrada:** ${escapeInline(lead.attachments_count ?? 0)}
- Las observaciones visuales son referencias de diseno; no confirman por si solas reglas funcionales o requisitos de accesibilidad.

## Arquitectura sugerida

Evaluar una de estas opciones segun el equipo, integraciones y requisitos confirmados:

- **Java Spring Boot + SQL** para una API estructurada, con validacion de dominio y persistencia relacional.
- **Node.js + SQL** para una API JavaScript/TypeScript con persistencia relacional.
- Mantener la base de datos como fuente de verdad; guardar metadatos de archivos y usar almacenamiento de objetos para binarios si se requieren adjuntos persistentes.
- Definir autenticacion, autorizacion, despliegue y observabilidad al confirmar usuarios y datos sensibles.

## Entidades y tablas propuestas

Propuesta inicial, sujeta al alcance funcional:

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

1. Los flujos de usuario acordados se implementan y se pueden completar en una prueba de extremo a extremo.
2. Los endpoints validan entradas; los casos validos persisten y se recuperan, y las entradas invalidas responden con errores 4xx.
3. Las entidades mantienen las relaciones e invariantes acordadas y cuentan con pruebas de persistencia.
4. Los adjuntos, si se incluyen, se almacenan fuera de la base de datos como binarios y su acceso se valida.
5. Las pruebas automatizadas definidas para la entrega pasan en CI o en el comando documentado del repositorio.
6. El cliente valida la interfaz, el alcance y las exclusiones antes de aprobar la entrega.

## Dudas abiertas para confirmar con el cliente

- Quienes usaran el producto y que roles o permisos necesitan?
- Cual es el flujo principal que debe quedar resuelto en la primera version?
- Que datos, catalogos o sistemas externos se deben integrar?
- Se requiere inicio de sesion, reportes, notificaciones o carga persistente de archivos?
- Que plataforma de despliegue, volumen esperado y requisitos de respaldo aplican?
- Que presupuesto, fecha objetivo y entregables se aprobaran formalmente?

## Prompt para Copilot Agent

\`\`\`text
Lee este SPEC.md y el repositorio antes de proponer cambios. Primero resume la arquitectura existente y contrasta cada requisito con el codigo actual. Implementa solo el alcance confirmado, en pasos pequenos y verificables. Usa las entidades, endpoints y criterios de aceptacion como propuestas que deben confirmarse, no como requisitos ya aprobados. Respeta las convenciones del proyecto, agrega pruebas enfocadas, ejecuta las pruebas y validaciones pertinentes, y reporta cualquier duda o decision pendiente. No incluyas secretos ni credenciales en codigo, logs o documentacion.
\`\`\`
`;
}
