/* Native Web Crypto AES-GCM + PBKDF2 passphrase encryption for local JSON export/import. */
(function (root) {
  "use strict";

  const FORMAT = "options-plan-encrypted-v1";
  const ITERATIONS = 120000;

  function toBase64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function fromBase64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function getSubtle() {
    const c = (typeof globalThis !== "undefined" && globalThis.crypto) || (typeof window !== "undefined" && window.crypto);
    if (!c || !c.subtle) {
      throw new Error("Web Crypto API is unavailable in this browser context (HTTPS required).");
    }
    return c;
  }

  async function deriveKey(passphrase, saltBytes) {
    const c = getSubtle();
    const enc = new TextEncoder();
    const baseKey = await c.subtle.importKey(
      "raw",
      enc.encode(passphrase),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );
    return c.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: saltBytes,
        iterations: ITERATIONS,
        hash: "SHA-256",
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  function isEncryptedEnvelope(obj) {
    return Boolean(obj && typeof obj === "object" && obj.format === FORMAT && obj.ciphertext && obj.iv && obj.salt);
  }

  async function encryptPayload(payloadObj, passphrase) {
    if (!passphrase || String(passphrase).length < 4) {
      throw new Error("Passphrase must be at least 4 characters.");
    }
    const c = getSubtle();
    const salt = c.getRandomValues(new Uint8Array(16));
    const iv = c.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(String(passphrase), salt);
    const plaintext = new TextEncoder().encode(JSON.stringify(payloadObj));
    const cipherBuf = await c.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
    return {
      format: FORMAT,
      alg: "AES-GCM",
      kdf: "PBKDF2-SHA256",
      iterations: ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(cipherBuf)),
    };
  }

  async function decryptPayload(envelope, passphrase) {
    if (!isEncryptedEnvelope(envelope)) {
      throw new Error("Not a valid encrypted snapshot envelope.");
    }
    if (!passphrase) {
      throw new Error("Enter the passphrase to decrypt this snapshot.");
    }
    const c = getSubtle();
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    const cipherBytes = fromBase64(envelope.ciphertext);
    const key = await deriveKey(String(passphrase), salt);
    try {
      const plainBuf = await c.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
      const text = new TextDecoder().decode(plainBuf);
      return JSON.parse(text);
    } catch {
      throw new Error("Incorrect passphrase or corrupted encrypted file.");
    }
  }

  const api = {
    FORMAT,
    isEncryptedEnvelope,
    encryptPayload,
    decryptPayload,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.CryptoStore = api;
})(typeof window !== "undefined" ? window : globalThis);
