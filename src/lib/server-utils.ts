import { createHash, randomBytes } from "crypto";

// ---- In-memory realtime bus (single process) ----
type ChatEvent = { type: string; data: unknown; at: number };
type Subscriber = (ev: ChatEvent) => void;

const globalBus = globalThis as unknown as {
  __chatSubs?: Map<string, Set<Subscriber>>;
  __typing?: Map<string, Map<string, { name: string; at: number }>>;
  __presence?: Map<string, Map<string, { name: string; at: number; color: string }>>;
  __rate?: Map<string, number[]>;
  __calls?: Map<string, unknown>;
};

if (!globalBus.__chatSubs) globalBus.__chatSubs = new Map();
if (!globalBus.__typing) globalBus.__typing = new Map();
if (!globalBus.__presence) globalBus.__presence = new Map();
if (!globalBus.__rate) globalBus.__rate = new Map();

export function publish(code: string, type: string, data: unknown) {
  const subs = globalBus.__chatSubs!.get(code.toUpperCase());
  if (!subs) return;
  const ev: ChatEvent = { type, data, at: Date.now() };
  for (const fn of subs) {
    try {
      fn(ev);
    } catch {}
  }
}

export function subscribe(code: string, fn: Subscriber) {
  const key = code.toUpperCase();
  if (!globalBus.__chatSubs!.has(key)) globalBus.__chatSubs!.set(key, new Set());
  globalBus.__chatSubs!.get(key)!.add(fn);
  return () => {
    globalBus.__chatSubs!.get(key)?.delete(fn);
  };
}

// typing
export function setTyping(code: string, anonId: string, name: string) {
  const key = code.toUpperCase();
  if (!globalBus.__typing!.has(key)) globalBus.__typing!.set(key, new Map());
  globalBus.__typing!.get(key)!.set(anonId, { name, at: Date.now() });
  publish(code, "typing", { anonId, name });
}
export function getTyping(code: string) {
  const m = globalBus.__typing!.get(code.toUpperCase());
  if (!m) return [];
  const now = Date.now();
  const out: { anonId: string; name: string; at: number }[] = [];
  for (const [anonId, v] of m) {
    if (now - v.at < 6000) out.push({ anonId, ...v });
    else m.delete(anonId);
  }
  return out;
}

// presence
export function setPresence(code: string, anonId: string, name: string, color: string) {
  const key = code.toUpperCase();
  if (!globalBus.__presence!.has(key)) globalBus.__presence!.set(key, new Map());
  globalBus.__presence!.get(key)!.set(anonId, { name, at: Date.now(), color });
}
export function getPresence(code: string) {
  const m = globalBus.__presence!.get(code.toUpperCase());
  if (!m) return [];
  const now = Date.now();
  const out: { anonId: string; name: string; color: string; at: number }[] = [];
  for (const [anonId, v] of m) {
    if (now - v.at < 45000) out.push({ anonId, ...v });
    else m.delete(anonId);
  }
  return out;
}

// rate limit: max N events per windowMs per key
export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfterMs: number } {
  const now = Date.now();
  const arr = globalBus.__rate!.get(key) ?? [];
  const fresh = arr.filter((t) => now - t < windowMs);
  if (fresh.length >= max) {
    const oldest = fresh[0];
    return { ok: false, retryAfterMs: windowMs - (now - oldest) };
  }
  fresh.push(now);
  globalBus.__rate!.set(key, fresh);
  return { ok: true, retryAfterMs: 0 };
}

export function getClientIp(req: Request): string {
  const h = (name: string) => req.headers.get(name) ?? "";
  return h("x-forwarded-for").split(",")[0].trim() || h("x-real-ip") || "local";
}

export function genCode(len = 8): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const buf = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += alphabet[buf[i] % alphabet.length];
  // pretty format XXXX-XXXX when 8
  if (len === 8) return `${s.slice(0, 4)}-${s.slice(4)}`;
  return s;
}
export function normalizeCode(raw: string): string {
  return (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
export function prettyCode(normalized: string): string {
  if (normalized.length === 8) return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
  return normalized;
}

export function hashPasscode(passcode: string): string {
  return createHash("sha256").update(`chatcode:${passcode}`).digest("hex");
}

export function sanitizeText(input: string, maxLen = 4000): string {
  if (typeof input !== "string") return "";
  return input.replace(/\u0000/g, "").slice(0, maxLen);
}

export const BLOCKED_EXTENSIONS = [
  ".exe", ".msi", ".bat", ".cmd", ".com", ".scr", ".ps1", ".vbs", ".js",
  ".jar", ".dll", ".sys", ".apk", ".dmg", ".sh", ".bash", ".py", ".pl",
];
export const ALLOWED_MIME_PREFIX = [
  "image/", "video/", "audio/", "application/pdf", "text/", "application/msword",
  "application/vnd", "application/zip", "application/json",
];
export function isBlockedFile(name: string, mime: string): string | null {
  const lower = (name ?? "").toLowerCase();
  for (const ext of BLOCKED_EXTENSIONS) {
    if (lower.endsWith(ext)) return `Executable/script files (${ext}) are blocked by the malware-scan hook.`;
  }
  // double-extension trick
  if (/\.(exe|scr|bat|ps1|sh)\./i.test(lower)) return "Suspicious double extension blocked.";
  return null;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
