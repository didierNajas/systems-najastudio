const SESSION_STORAGE_KEY = "najas-systems-session-id";
const UTM_PARAMETERS = ["utm_source", "utm_medium", "utm_campaign"];
const INITIAL_GREETING = "¿En qué tipo de proyecto te gustaría trabajar?";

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
  const message = messageList.ownerDocument.createElement("p");
  message.className = `chat-message chat-message--${role}`;
  message.textContent = String(text ?? "");
  messageList.append(message);
  messageList.scrollTop = messageList.scrollHeight;
  return message;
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
    chatSend,
  ];
  if (requiredElements.some((element) => !element)) {
    throw new Error("Faltan elementos requeridos para inicializar el chat.");
  }

  const storage = windowRef.localStorage;
  const cryptoApi = windowRef.crypto;
  let sessionId = getSessionId(storage, cryptoApi);
  const attribution = getAttribution(windowRef);

  function setChatOpen(open) {
    chatPanel.hidden = !open;
    chatToggle.setAttribute("aria-expanded", String(open));
    if (open) {
      chatInput.focus();
    }
  }

  async function sendMessage(rawMessage) {
    const message = rawMessage.trim();
    if (!message || chatSend.disabled) {
      return;
    }

    appendChatMessage(chatMessages, message, "user");
    chatInput.value = "";
    leadNotice.hidden = true;
    chatSend.disabled = true;
    newConversation.disabled = true;
    chatStatus.textContent = "Enviando...";

    try {
      const response = await fetchImpl("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          message,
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
      if (visibleReply) {
        appendChatMessage(chatMessages, visibleReply, "assistant");
      } else if (result.leadSaved !== true) {
        chatStatus.textContent = getChatErrorMessage("response");
        return;
      }

      if (result.leadSaved === true) {
        leadNotice.hidden = false;
      }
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
    chatStatus.textContent = "Nueva conversación iniciada.";
    leadNotice.hidden = true;
    chatInput.focus();
  });

  for (const button of quickQuestions) {
    button.addEventListener("click", () => {
      void sendMessage(button.dataset.quickQuestion || button.textContent);
    });
  }

  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendMessage(chatInput.value);
  });
}

if (typeof document !== "undefined") {
  initializeChat();
}
