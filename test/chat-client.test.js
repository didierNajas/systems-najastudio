import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const appPath = fileURLToPath(new URL("../public/app.js", import.meta.url));

async function loadClient() {
  assert.ok(existsSync(appPath), "public/app.js should exist");
  return import("../public/app.js");
}

function createStorage(initialValue = null) {
  const values = new Map();
  if (initialValue !== null) {
    values.set("najas-systems-session-id", initialValue);
  }
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, nextValue) => {
      values.set(key, nextValue);
    },
    get value() {
      return values.get("najas-systems-session-id") ?? null;
    },
  };
}

class FakeElement {
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
    this.listeners = new Map();
    this.children = [];
    this.childNodes = [];
    this.dataset = {};
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this._textContent = "";
    this.scrollHeight = 0;
    this.files = [];
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  trigger(type, event = {}) {
    return this.listeners.get(type)?.(event);
  }

  append(...elements) {
    this.children.push(...elements);
    this.childNodes.push(...elements);
  }

  replaceChildren(...elements) {
    this.children = elements;
    this.childNodes = [...elements];
    this._textContent = "";
  }

  get textContent() {
    return this.childNodes.length > 0
      ? this.childNodes.map((child) => child.textContent ?? "").join("")
      : this._textContent;
  }

  set textContent(value) {
    this._textContent = String(value ?? "");
    this.children = [];
    this.childNodes = [];
  }

  setAttribute(name, value) {
    this[name] = value;
  }

  focus() {}

  click() {
    this.clicked = true;
  }
}

function createChatDom() {
  const elements = {};
  const quickQuestions = [new FakeElement(null)];
  quickQuestions[0].dataset.quickQuestion = "¿Cuánto cuesta una web?";
  const openChatButtons = [new FakeElement(null)];
  const documentRef = {
    createElement(tagName) {
      const element = new FakeElement(documentRef);
      element.tagName = tagName;
      return element;
    },
    createTextNode: (text) => ({ textContent: String(text) }),
    getElementById(id) {
      return elements[id];
    },
    querySelectorAll(selector) {
      return selector === "[data-quick-question]"
        ? quickQuestions
        : openChatButtons;
    },
  };

  for (const id of [
    "chat-toggle",
    "chat-panel",
    "chat-close",
    "new-conversation",
    "chat-messages",
    "chat-status",
    "lead-notice",
    "chat-form",
    "chat-input",
    "chat-images",
    "chat-attachments",
    "chat-attach",
    "chat-send",
  ]) {
    elements[id] = new FakeElement(documentRef);
  }

  return { documentRef, elements, openChatButtons, quickQuestions };
}

function createWindowRef({ search = "", sessionStorage = createStorage() } = {}) {
  const storage = createStorage();
  return {
    localStorage: storage,
    sessionStorage,
    location: { search },
    crypto: { randomUUID: () => `uuid-${Math.random()}` },
    storage,
  };
}

function createImageProcessingMocks() {
  const dimensions = {};
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return { drawImage() {} };
    },
    toDataURL(mimeType, quality) {
      dimensions.encoded = { mimeType, quality };
      return `data:${mimeType};base64,aGVsbG8=`;
    },
  };
  class FakeFileReader {
    readAsDataURL(file) {
      this.result = `data:${file.type};base64,aGVsbG8=`;
      this.onload();
    }
  }
  class FakeImage {
    naturalWidth = 2000;
    naturalHeight = 1000;

    set src(value) {
      this.source = value;
      this.onload();
    }
  }
  return {
    dimensions,
    windowRef: {
      FileReader: FakeFileReader,
      Image: FakeImage,
    },
    documentRef: {
      createElement(tagName) {
        assert.equal(tagName, "canvas");
        return canvas;
      },
    },
    canvas,
  };
}

test("chat session IDs are prefixed, persisted, reused, and replaceable", async () => {
  const { getSessionId } = await loadClient();
  const storage = createStorage();
  let uuid = 0;
  const cryptoApi = { randomUUID: () => `uuid-${++uuid}` };

  assert.equal(getSessionId(storage, cryptoApi), "web-uuid-1");
  assert.equal(storage.value, "web-uuid-1");
  assert.equal(getSessionId(storage, cryptoApi), "web-uuid-1");
  assert.equal(getSessionId(storage, cryptoApi, true), "web-uuid-2");
  assert.equal(getSessionId(createStorage("legacy-id"), cryptoApi), "web-uuid-3");
});

test("chat messages render as text and LEAD_DATA lines are removed", async () => {
  const { appendChatMessage, sanitizeReply } = await loadClient();
  const documentRef = {
    createElement(tagName) {
      const element = new FakeElement(documentRef);
      element.tagName = tagName;
      return element;
    },
    createTextNode: (text) => ({ textContent: String(text) }),
  };
  const messageList = {
    ownerDocument: documentRef,
    append(message) {
      this.message = message;
    },
    scrollHeight: 50,
  };
  const untrustedText = '<img src=x onerror="alert(1)">';

  appendChatMessage(messageList, untrustedText, "assistant");

  assert.equal(messageList.message.textContent, untrustedText);
  assert.equal(messageList.message.className, "chat-message chat-message--assistant");
  assert.equal(
    sanitizeReply("Respuesta visible\nLEAD_DATA: {\"contacto\":\"privado\"}\nSiguiente línea"),
    "Respuesta visible\nSiguiente línea",
  );

  const formattedMessage = appendChatMessage(
    messageList,
    "## **Resumen ejecutivo**\n**Inversión:** $950.000 COP",
    "assistant",
  );
  assert.doesNotMatch(formattedMessage.textContent, /\*\*/);
  assert.equal(
    formattedMessage.children[0].textContent,
    "Resumen ejecutivo",
  );
  assert.equal(formattedMessage.children[0].tagName, "h4");
  assert.equal(formattedMessage.children[0].children[0].tagName, "strong");
  assert.match(formattedMessage.children[0].className, /chat-message-heading/);
  assert.equal(formattedMessage.children[2].children[0].tagName, "strong");
  assert.equal(formattedMessage.children[2].children[0].textContent, "Inversión:");
});

test("chat request errors have clear Spanish messages", async () => {
  const { getChatErrorMessage } = await loadClient();

  assert.match(getChatErrorMessage(400), /No pudimos enviar/);
  assert.match(getChatErrorMessage(429), /muchas solicitudes/i);
  assert.match(getChatErrorMessage("network"), /conectar con el servidor/i);
});

test("reference images resize to the longest-side and quality limits", async () => {
  const { resizeImageFile } = await loadClient();
  const { dimensions, windowRef, documentRef, canvas } =
    createImageProcessingMocks();

  const result = await resizeImageFile(
    { type: "image/png" },
    { documentRef, windowRef },
  );

  assert.equal(canvas.width, 1280);
  assert.equal(canvas.height, 640);
  assert.deepEqual(dimensions.encoded, {
    mimeType: "image/png",
    quality: 0.82,
  });
  assert.deepEqual(result, {
    mimeType: "image/png",
    dataUrl: "data:image/png;base64,aGVsbG8=",
  });
});

test("chat limits previews, removes selected images, and sends resized images", async () => {
  const { initializeChat } = await loadClient();
  const { documentRef, elements } = createChatDom();
  const imageMocks = createImageProcessingMocks();
  const windowRef = createWindowRef();
  Object.assign(windowRef, imageMocks.windowRef);
  documentRef.createElement = (tagName) =>
    tagName === "canvas"
      ? imageMocks.canvas
      : new FakeElement(documentRef);
  let capturedBody;
  let shouldFailRequest = true;
  const fetchImpl = async (_url, options) => {
    capturedBody = JSON.parse(options.body);
    if (shouldFailRequest) {
      return { ok: false, status: 500 };
    }
    return { ok: true, json: async () => ({ reply: "Recibido" }) };
  };

  initializeChat({ documentRef, windowRef, fetchImpl });
  elements["chat-attach"].trigger("click");
  assert.equal(elements["chat-images"].clicked, true);

  elements["chat-images"].files = [
    { type: "image/png" },
    { type: "image/jpeg" },
    { type: "image/webp" },
  ];
  elements["chat-images"].trigger("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(elements["chat-attachments"].children.length, 2);
  assert.match(elements["chat-status"].textContent, /hasta 2 imágenes/);

  elements["chat-attachments"].children[0].children[1].trigger("click");
  assert.equal(elements["chat-attachments"].children.length, 1);
  elements["chat-input"].value = "Analiza el diseño";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(elements["chat-attachments"].children.length, 1);
  shouldFailRequest = false;
  elements["chat-input"].value = "Analiza el diseño";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(capturedBody.message, "Analiza el diseño");
  assert.equal(capturedBody.images.length, 1);
  assert.deepEqual(capturedBody.images[0], {
    mimeType: "image/jpeg",
    dataUrl: "data:image/jpeg;base64,aGVsbG8=",
  });
  assert.equal(elements["chat-attachments"].children.length, 0);
  assert.equal(elements["chat-attachments"].hidden, true);
});

test("chat sends the API contract, renders safely, and shows a saved lead only for true", async () => {
  const { initializeChat } = await loadClient();
  const { documentRef, elements, openChatButtons } = createChatDom();
  const windowRef = createWindowRef();
  let fetchCount = 0;
  let capturedRequest;
  const fetchImpl = async (url, options) => {
    capturedRequest = { url, options };
    fetchCount += 1;
    return {
      ok: true,
      json: async () => ({
        reply:
          fetchCount === 1
            ? '<b>Hola</b>\nLEAD_DATA: {"contacto":"privado"}'
            : "Respuesta normal",
        leadSaved: fetchCount === 2,
      }),
    };
  };

  initializeChat({ documentRef, windowRef, fetchImpl });
  openChatButtons[0].trigger("click");
  assert.equal(elements["chat-panel"].hidden, false);

  elements["chat-input"].value = "Necesito una página";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  assert.equal(elements["chat-send"].disabled, true);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(capturedRequest.url, "/api/chat");
  assert.equal(capturedRequest.options.method, "POST");
  assert.equal(capturedRequest.options.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(capturedRequest.options.body), {
    sessionId: windowRef.storage.value,
    message: "Necesito una página",
  });
  assert.match(windowRef.storage.value, /^web-/);
  assert.equal(elements["chat-send"].disabled, false);
  assert.equal(elements["lead-notice"].hidden, true);
  assert.equal(elements["chat-messages"].children[1].textContent, "<b>Hola</b>");
  assert.equal(elements["chat-messages"].children[1].innerHTML, undefined);

  elements["chat-input"].value = "Confirmo el resumen";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(elements["lead-notice"].hidden, false);

  elements["new-conversation"].trigger("click");
  assert.equal(elements["chat-messages"].children.length, 1);
  assert.equal(elements["lead-notice"].hidden, true);

  elements["chat-input"].value = "Una consulta";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(elements["lead-notice"].hidden, true);
});

test("chat persists URL attribution in session storage and sends it on later loads", async () => {
  const { initializeChat } = await loadClient();
  const sessionStorage = createStorage();
  let capturedBody;
  const fetchImpl = async (_url, options) => {
    capturedBody = JSON.parse(options.body);
    return { ok: true, json: async () => ({ reply: "Respuesta", leadSaved: false }) };
  };

  for (const search of [
    "?utm_source=instagram&utm_medium=social&utm_campaign=navidad",
    "",
  ]) {
    const { documentRef, elements } = createChatDom();
    initializeChat({
      documentRef,
      windowRef: createWindowRef({ search, sessionStorage }),
      fetchImpl,
    });
    elements["chat-input"].value = "Necesito una propuesta";
    elements["chat-form"].trigger("submit", { preventDefault() {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  assert.deepEqual(capturedBody.attribution, {
    utm_source: "instagram",
    utm_medium: "social",
    utm_campaign: "navidad",
  });
  assert.equal(
    sessionStorage.getItem("najas-systems-utm_source"),
    "instagram",
  );
  assert.equal(
    sessionStorage.getItem("najas-systems-utm_medium"),
    "social",
  );
  assert.equal(
    sessionStorage.getItem("najas-systems-utm_campaign"),
    "navidad",
  );
});

test("chat restores the send button and explains HTTP 429 and network errors", async () => {
  const { initializeChat } = await loadClient();
  const { documentRef, elements } = createChatDom();
  let shouldFailNetwork = false;
  const fetchImpl = async () => {
    if (shouldFailNetwork) {
      throw new TypeError("fetch failed");
    }
    return { ok: false, status: 429 };
  };

  initializeChat({ documentRef, windowRef: createWindowRef(), fetchImpl });
  elements["chat-input"].value = "Primera pregunta";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(elements["chat-status"].textContent, /muchas solicitudes/i);
  assert.equal(elements["chat-send"].disabled, false);

  shouldFailNetwork = true;
  elements["chat-input"].value = "Segunda pregunta";
  elements["chat-form"].trigger("submit", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(elements["chat-status"].textContent, /conectar con el servidor/i);
  assert.equal(elements["chat-send"].disabled, false);
});
