const PBKDF2_ITERATIONS = 100000;

export function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

export function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashPin(pin, saltHex = null) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(pin)),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return { saltHex: toHex(salt), hashHex: toHex(derivedBits) };
}

export async function verifyPinHash(pin, saltHex, expectedHashHex) {
  if (!saltHex || !expectedHashHex) return false;
  const { hashHex } = await hashPin(pin, saltHex);
  return constantTimeEqual(hashHex, expectedHashHex);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(String(value))
  );
  return toHex(digest);
}

export function generateUuid() {
  return crypto.randomUUID();
}

export function generateVoucherCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return "NFD-" + Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function generateQrToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return "nfq_" + toHex(bytes);
}

export function createCryptographyAdapter() {
  return {
    hashPin,
    verifyPinHash,
    sha256Hex,
    constantTimeEqual,
    uuid: generateUuid,
    voucherCode: generateVoucherCode,
    qrToken: generateQrToken,
  };
}
