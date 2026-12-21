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

## Dudas abiertas para confirmar con el cliente

- Quienes usaran el producto y que roles o permisos necesitan?
- Cual es el flujo principal que debe quedar resuelto en la primera version?
- Que datos, catalogos o sistemas externos se deben integrar?
- Se requiere inicio de sesion, reportes, notificaciones o carga persistente de archivos?
- Que plataforma de despliegue, volumen esperado y requisitos de respaldo aplican?
- Que presupuesto, fecha objetivo y entregables se aprobaran formalmente?

## Prompt para Copilot Agent

\`\`\`text
Actua como Copilot Fusion / Agent y usa este documento como especificacion de trabajo. Lee primero el repositorio y sus instrucciones; resume la arquitectura, estructura de carpetas, convenciones y pruebas existentes antes de proponer cambios. Implementa unicamente el MVP y los criterios confirmados; identifica como preguntas cualquier dato "Por confirmar" y no inventes decisiones de negocio.

Organiza el trabajo en cambios pequenos que respeten la estructura existente: separa responsabilidades entre interfaz, logica de negocio, persistencia e integraciones siguiendo los patrones ya presentes, sin crear capas o dependencias innecesarias. Valida entradas en los limites del sistema, controla errores de forma explicita y protege credenciales, datos personales y archivos. No guardes secretos ni contenido base64 en codigo, logs o documentacion.

Agrega pruebas unitarias para reglas y validaciones y pruebas de integracion para flujos, persistencia e integraciones acordadas. Verifica criterios de aceptacion con casos validos y casos invalidos, ejecuta las pruebas y comprobaciones relevantes del repositorio, y reporta archivos cambiados, comandos ejecutados, resultados y dudas pendientes. No declares terminado un requisito que no tenga una verificacion correspondiente.
\`\`\`

## Alcance y exclusiones comerciales

### Alcance inicial del MVP

- Entender y documentar los flujos principales de **${escapeInline(projectName)}**.
- Definir una primera entrega funcional con interfaz, reglas de negocio, persistencia y pruebas acordadas con el cliente.
- Delimitar integraciones, roles y datos despues de resolver las dudas abiertas.

### Exclusiones expresas

- El dominio, hosting, servidores en la nube e infraestructura son por cuenta del cliente.
- El consumo de APIs de inteligencia artificial y otros servicios de terceros es por cuenta del cliente.
- Funcionalidades, integraciones o soporte que no esten expresamente incluidos en el alcance aprobado.

## Borrador de propuesta formal y contrato de servicios

**Lugar:** Bogota, Colombia.
**Partes:** prestador de servicios y cliente identificados en la aprobacion comercial.
**Estado:** borrador de referencia sujeto a revision y aprobacion expresa de ambas partes; no sustituye la asesoria juridica.

### 1. Objeto y alcance del MVP

El prestador implementara un MVP de **${escapeInline(projectName)}**, limitado a los modulos, flujos, integraciones y criterios de aceptacion descritos en este documento y aprobados por escrito. Los cambios de alcance requieren estimacion y aprobacion separadas.

### 2. Entregables

- Especificacion funcional y tecnica del alcance aprobado.
- MVP funcional con los modulos, flujos e integraciones aprobados.
- Codigo fuente de lo desarrollado y guia basica de configuracion y uso.
- Pruebas acordadas y entrega de resultados de validacion.

### 3. Plazo de referencia

Plazo estimado de **4 a 8 semanas calendario** desde la aprobacion del alcance, el pago del anticipo y la entrega de accesos e insumos necesarios. El cronograma definitivo se acuerda por escrito y puede ajustarse por cambios de alcance o demoras atribuibles a terceros o al cliente.

### 4. Inversion y forma de pago

**Inversion de referencia:** ${budget}. El valor final, impuestos aplicables y vigencia de la oferta deben confirmarse en la propuesta aprobada.

- **50% de anticipo** para iniciar el trabajo.
- **50% contra entrega** del MVP acordado.
- Medios de pago: transferencia bancaria, Nequi, Daviplata, Bre-B y PSE.

### 5. Exclusiones y costos a cargo del cliente

No estan incluidos en la inversion y seran pagados directamente por el cliente: dominio, hosting, servidores en la nube, consumo de APIs de IA, licencias y servicios de terceros. Tampoco se incluyen cambios de alcance ni desarrollos no descritos y aprobados por escrito.

### 6. Propiedad intelectual

La cesion al cliente de la propiedad intelectual y los derechos patrimoniales sobre los entregables desarrollados especificamente para el proyecto queda condicionada al pago total, incluido el pago final. Las herramientas, componentes y materiales preexistentes de cada parte conservan su titularidad.

### 7. Confidencialidad

Las partes acuerdan confidencialidad y mantendran reservada la informacion no publica recibida para ejecutar el proyecto; la usaran unicamente para ese fin, salvo autorizacion escrita o deber legal aplicable.

### 8. Soporte correctivo

Se incluyen **30 dias calendario** de soporte correctivo contados desde la entrega para corregir bugs reproducibles atribuibles a lo entregado y dentro del alcance aprobado. Nuevas funcionalidades, cambios solicitados y fallas de servicios de terceros se cotizaran por separado.
`;
}
