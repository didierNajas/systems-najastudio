# Diseño: landing de Najas Systems Studio

## Estructura de `public/`

- `index.html`: landing en español con hero, servicios y tarifas, condiciones comerciales, stack, footer y widget flotante de chat.
- `styles.css`: estilos responsive con variables CSS; tipografía monoespaciada únicamente para la firma Java y los precios.
- `app.js`: módulo ESM para conservar la sesión, abrir y reiniciar el chat, enviar mensajes y mostrar estados, errores y confirmación de solicitud registrada. El footer incluye un marcador de enlace al portafolio para reemplazar por la URL final.

## Contrato de `/api/chat`

- Solicitud: `POST` con `Content-Type: application/json` y cuerpo `{ "sessionId": "web-…", "message": "…" }`.
- Respuesta: JSON con `reply`, `source` y `leadSaved`; el cliente renderiza el texto con `textContent` y muestra una confirmación discreta solo cuando `leadSaved` es `true`.
- Errores gestionados por el cliente: fallos de red, HTTP 400 y HTTP 429; el envío permanece deshabilitado mientras la solicitud está en curso.
