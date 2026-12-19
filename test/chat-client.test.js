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
    this.dataset = {};
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.textContent = "";
    this.scrollHeight = 0;
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  trigger(type, event = {}) {
    return this.listeners.get(type)?.(event);
  }

  append(element) {
    this.children.push(element);
  }

  replaceChildren(...elements) {
    this.children = elements;
  }

  setAttribute(name, value) {
    this[name] = value;
  }

  focus() {}
}

function createChatDom() {
  const elements = {};
  const quickQuestions = [new FakeElement(null)];
  quickQuestions[0].dataset.quickQuestion = "¿Cuánto cuesta una web?";
  const openChatButtons = [new FakeElement(null)];
  const documentRef = {
    createElement: () => new FakeElement(documentRef),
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
    createElement: (tagName) => ({ tagName, className: "", textContent: "" }),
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
});

test("chat request errors have clear Spanish messages", async () => {
  const { getChatErrorMessage } = await loadClient();

  assert.match(getChatErrorMessage(400), /No pudimos enviar/);
  assert.match(getChatErrorMessage(429), /muchas solicitudes/i);
  assert.match(getChatErrorMessage("network"), /conectar con el servidor/i);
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
        leadSaved: fetchCount === 1,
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
  assert.equal(elements["lead-notice"].hidden, false);
  assert.equal(elements["chat-messages"].children[1].textContent, "<b>Hola</b>");
  assert.equal(elements["chat-messages"].children[1].innerHTML, undefined);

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
