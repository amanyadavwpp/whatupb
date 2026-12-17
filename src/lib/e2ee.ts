"use client";
// Optional E2EE: AES-GCM with PBKDF2 derived from code+passcode.
// Stored payload format: "ENC1:<base64 iv>:<base64 ciphertext>"
export async function deriveKey(codeNorm: string, passcode: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(`flashchat:${codeNorm}:${passcode}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode(`salt:${codeNorm}`), iterations: 120000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function encryptText(plain: string, codeNorm: string, passcode: string): Promise<string> {
  const key = await deriveKey(codeNorm, passcode);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as unknown as BufferSource }, key, new TextEncoder().encode(plain));
  return `ENC1:${b64(iv)}:${b64(ct)}`;
}
export async function decryptText(payload: string, codeNorm: string, passcode: string): Promise<string | null> {
  try {
    if (!payload.startsWith("ENC1:")) return null;
    const [, ivB64, ctB64] = payload.split(":");
    const key = await deriveKey(codeNorm, passcode);
    const iv = unb64(ivB64);
    const ct = unb64(ctB64);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as unknown as BufferSource }, key, ct as unknown as BufferSource);
    return new TextDecoder().decode(pt);
  } catch { return null; }
}
export function isEncryptedPayload(s: string): boolean {
  return typeof s === "string" && s.startsWith("ENC1:");
}
