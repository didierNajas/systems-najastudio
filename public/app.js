const SESSION_STORAGE_KEY = "najas-systems-session-id";
const UTM_PARAMETERS = ["utm_source", "utm_medium", "utm_campaign"];
const INITIAL_GREETING = "¿En qué tipo de proyecto te gustaría trabajar?";
const MAX_PENDING_IMAGES = 2;
const MAX_IMAGE_DIMENSION = 1280;
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export function getSessionId(
  storage,
  cryptoApi,
  startNewConversation = false,
) {
  const savedSessionId = storage.getItem(SESSION_STORAGE_KEY);
  if (!startNewConversation && savedSessionId?.startsWith("web-")) {
    return savedSessionId;
  }

  const sessionId = `web-${cryptoApi.randomUUID()}`;
  storage.setItem(SESSION_STORAGE_KEY, sessionId);
  return sessionId;
}

export function appendChatMessage(messageList, text, role) {
  const documentRef = messageList.ownerDocument;
  const message = documentRef.createElement(
    role === "assistant" ? "div" : "p",
  );
  message.className = `chat-message chat-message--${role}`;
  if (role === "assistant") {
    appendFormattedAssistantReply(message, String(text ?? ""), documentRef);
  } else {
    message.textContent = String(text ?? "");
  }
  messageList.append(message);
  messageList.scrollTop = messageList.scrollHeight;
  return message;
}

function appendInlineReplyText(parent, text, documentRef) {
  const boldPattern = /\*\*(.+?)\*\*/g;
  let position = 0;

  for (const match of text.matchAll(boldPattern)) {
    if (match.index > position) {
      parent.append(
        documentRef.createTextNode(
          text.slice(position, match.index).replaceAll("**", ""),
        ),
      );
    }
    const emphasis = documentRef.createElement("strong");
    emphasis.textContent = match[1];
    parent.append(emphasis);
    position = match.index + match[0].length;
  }

  if (position < text.length) {
    parent.append(
      documentRef.createTextNode(
        text.slice(position).replaceAll("**", ""),
      ),
    );
  }
}

function appendFormattedAssistantReply(message, text, documentRef) {
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (index > 0) {
      message.append(documentRef.createElement("br"));
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    const boldHeading = /^\*\*(.+)\*\*$/.exec(line.trim());
    const content = heading?.[2] ?? boldHeading?.[1] ?? line;
    const level = heading?.[1].length ?? 3;
    const lineElement = documentRef.createElement(
      heading || boldHeading ? `h${level + 2}` : "span",
    );

    if (heading || boldHeading) {
      lineElement.className = `chat-message-heading chat-message-heading--${level}`;
    }

    appendInlineReplyText(lineElement, content, documentRef);
    message.append(lineElement);
  });
}

export function sanitizeReply(reply) {
  return String(reply ?? "")
    .split(/\r?\n/)
    .filter((line) => !line.includes("LEAD_DATA:"))
    .join("\n")
    .trim();
}

export function getChatErrorMessage(status) {
  if (status === 400) {
    return "No pudimos enviar ese mensaje. Revisa el texto e inténtalo de nuevo.";
  }
  if (status === 429) {
    return "Hay muchas solicitudes en este momento. Espera un minuto e inténtalo de nuevo.";
  }
  if (status === "network") {
    return "No pudimos conectar con el servidor. Verifica tu conexión e inténtalo de nuevo.";
  }
  return "No pudimos completar la solicitud. Inténtalo de nuevo.";
}

export async function resizeImageFile(
  file,
  { documentRef, windowRef },
) {
  if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Formato de imagen no permitido.");
  }

  const sourceDataUrl = await new Promise((resolve, reject) => {
    const reader = new windowRef.FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("No pudimos leer la imagen."));
    reader.readAsDataURL(file);
  });
  const image = new windowRef.Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("No pudimos procesar la imagen."));
    image.src = sourceDataUrl;
  });

  const originalWidth = image.naturalWidth || image.width;
  const originalHeight = image.naturalHeight || image.height;
  if (!originalWidth || !originalHeight) {
    throw new Error("La imagen no tiene dimensiones válidas.");
  }

  const scale = Math.min(
    1,
    MAX_IMAGE_DIMENSION / Math.max(originalWidth, originalHeight),
  );
  const canvas = documentRef.createElement("canvas");
  canvas.width = Math.max(1, Math.round(originalWidth * scale));
  canvas.height = Math.max(1, Math.round(originalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No pudimos preparar la imagen.");
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL(file.type, 0.82);
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const padding = base64.endsWith("==")
    ? 2
    : base64.endsWith("=")
      ? 1
      : 0;
  const decodedSize = (base64.length * 3) / 4 - padding;
  if (decodedSize > MAX_IMAGE_BYTES) {
    throw new Error("La imagen sigue superando el límite de 1.5 MB.");
  }

  return { mimeType: file.type, dataUrl };
}

function getAttribution(windowRef) {
  const searchParams = new URLSearchParams(windowRef.location.search);
  const attribution = {};

  for (const parameter of UTM_PARAMETERS) {
    const storageKey = `najas-systems-${parameter}`;
    const queryValue = searchParams.get(parameter);
    if (queryValue) {
      windowRef.sessionStorage.setItem(storageKey, queryValue);
    }

    const savedValue = windowRef.sessionStorage.getItem(storageKey);
    if (savedValue) {
      attribution[parameter] = savedValue;
    }
  }

  return Object.keys(attribution).length > 0 ? attribution : undefined;
}

class ChatRequestError extends Error {
  constructor(status) {
    super(`Solicitud de chat rechazada: HTTP ${status}`);
    this.status = status;
  }
}

export function initializeChat({
  documentRef = document,
  windowRef = window,
  fetchImpl = fetch,
} = {}) {
  const chatToggle = documentRef.getElementById("chat-toggle");
  const chatPanel = documentRef.getElementById("chat-panel");
  const chatClose = documentRef.getElementById("chat-close");
  const newConversation = documentRef.getElementById("new-conversation");
  const chatMessages = documentRef.getElementById("chat-messages");
  const chatStatus = documentRef.getElementById("chat-status");
  const leadNotice = documentRef.getElementById("lead-notice");
  const chatForm = documentRef.getElementById("chat-form");
  const chatInput = documentRef.getElementById("chat-input");
  const chatImages = documentRef.getElementById("chat-images");
  const chatAttachments = documentRef.getElementById("chat-attachments");
  const chatAttach = documentRef.getElementById("chat-attach");
  const chatSend = documentRef.getElementById("chat-send");
  const quickQuestions = documentRef.querySelectorAll("[data-quick-question]");
  const openChatButtons = documentRef.querySelectorAll("[data-open-chat]");

  const requiredElements = [
    chatToggle,
    chatPanel,
    chatClose,
    newConversation,
    chatMessages,
    chatStatus,
    leadNotice,
    chatForm,
    chatInput,
    chatImages,
    chatAttachments,
    chatAttach,
    chatSend,
  ];
  if (requiredElements.some((element) => !element)) {
    throw new Error("Faltan elementos requeridos para inicializar el chat.");
  }

  const storage = windowRef.localStorage;
  const cryptoApi = windowRef.crypto;
  let sessionId = getSessionId(storage, cryptoApi);
  const attribution = getAttribution(windowRef);
  const pendingImages = [];

  function renderAttachments() {
    chatAttachments.replaceChildren();
    chatAttachments.hidden = pendingImages.length === 0;

    pendingImages.forEach(({ dataUrl }, index) => {
      const preview = documentRef.createElement("div");
      preview.className = "chat-attachment-preview";

      const image = documentRef.createElement("img");
      image.src = dataUrl;
      image.alt = `Vista previa de imagen ${index + 1}`;

      const removeButton = documentRef.createElement("button");
      removeButton.className = "chat-attachment-remove";
      removeButton.type = "button";
      removeButton.setAttribute(
        "aria-label",
        `Quitar imagen ${index + 1}`,
      );
      removeButton.textContent = "×";
      removeButton.addEventListener("click", () => {
        pendingImages.splice(index, 1);
        renderAttachments();
      });

      preview.append(image, removeButton);
      chatAttachments.append(preview);
    });
  }

  async function handleImageSelection() {
    const selectedFiles = Array.from(chatImages.files || []);
    const availableSlots = MAX_PENDING_IMAGES - pendingImages.length;
    const filesToProcess = selectedFiles.slice(0, availableSlots);
    let processingFailed = false;

    for (const file of filesToProcess) {
      try {
        pendingImages.push(
          await resizeImageFile(file, { documentRef, windowRef }),
        );
      } catch {
        processingFailed = true;
      }
    }

    chatImages.value = "";
    renderAttachments();
    if (processingFailed) {
      chatStatus.textContent =
        "No pudimos preparar una imagen. Usa PNG, JPEG o WebP de hasta 1.5 MB.";
    } else if (selectedFiles.length > availableSlots) {
      chatStatus.textContent = "Puedes adjuntar hasta 2 imágenes.";
    } else {
      chatStatus.textContent = "";
    }
  }

  function setChatOpen(open) {
    chatPanel.hidden = !open;
    chatToggle.setAttribute("aria-expanded", String(open));
    if (open) {
      chatInput.focus();
    }
  }

  async function sendMessage(rawMessage) {
    const message =
      rawMessage.trim() ||
      (pendingImages.length > 0
        ? "Analiza estas imágenes de referencia."
        : "");
    if (!message || chatSend.disabled) {
      return;
    }

    appendChatMessage(chatMessages, message, "user");
    chatInput.value = "";
    leadNotice.hidden = true;
    chatSend.disabled = true;
    chatAttach.disabled = true;
    newConversation.disabled = true;
    chatStatus.textContent = "Enviando...";
    const images = pendingImages.map(({ mimeType, dataUrl }) => ({
      mimeType,
      dataUrl,
    }));

    try {
      const response = await fetchImpl("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          message,
          ...(images.length > 0 ? { images } : {}),
          ...(attribution ? { attribution } : {}),
        }),
      });

      if (!response.ok) {
        throw new ChatRequestError(response.status);
      }

      const result = await response.json();
      if (!result || typeof result.reply !== "string") {
        chatStatus.textContent = getChatErrorMessage("response");
        return;
      }

      const visibleReply = sanitizeReply(result.reply);
      const confirmedLeadSaved = result.leadSaved === true;
      if (visibleReply) {
        appendChatMessage(chatMessages, visibleReply, "assistant");
      } else if (!confirmedLeadSaved) {
        chatStatus.textContent = getChatErrorMessage("response");
        return;
      }

      if (confirmedLeadSaved) {
        leadNotice.hidden = false;
      }
      pendingImages.length = 0;
      renderAttachments();
      chatStatus.textContent = "";
    } catch (error) {
      if (error instanceof ChatRequestError) {
        chatStatus.textContent = getChatErrorMessage(error.status);
      } else if (error instanceof SyntaxError) {
        chatStatus.textContent = getChatErrorMessage("response");
      } else {
        chatStatus.textContent = getChatErrorMessage("network");
      }
    } finally {
      chatSend.disabled = false;
      chatAttach.disabled = false;
      newConversation.disabled = false;
      if (chatStatus.textContent === "Enviando...") {
        chatStatus.textContent = "";
      }
    }
  }

  for (const button of openChatButtons) {
    button.addEventListener("click", () => setChatOpen(true));
  }

  chatToggle.addEventListener("click", () =>
    setChatOpen(chatPanel.hidden),
  );
  chatClose.addEventListener("click", () => setChatOpen(false));

  newConversation.addEventListener("click", () => {
    sessionId = getSessionId(storage, cryptoApi, true);
    chatMessages.replaceChildren();
    appendChatMessage(chatMessages, INITIAL_GREETING, "assistant");
    chatInput.value = "";
    pendingImages.length = 0;
    chatImages.value = "";
    renderAttachments();
    chatStatus.textContent = "Nueva conversación iniciada.";
    leadNotice.hidden = true;
    chatInput.focus();
  });

  for (const button of quickQuestions) {
    button.addEventListener("click", () => {
      void sendMessage(button.dataset.quickQuestion || button.textContent);
    });
  }

  chatAttach.addEventListener("click", () => chatImages.click());
  chatImages.addEventListener("change", () => {
    void handleImageSelection();
  });

  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendMessage(chatInput.value);
  });
}

if (typeof document !== "undefined") {
  initializeChat();
}
