"use client";
export const AVATAR_COLORS = [
  "#25D366", "#34B7F1", "#FF6B6B", "#FFA502", "#A55EEA",
  "#26de81", "#FD79A8", "#00CEC9", "#6C5CE7", "#E17055",
  "#0984E3", "#E84393", "#00B894", "#FDCB6E", "#D63031",
];

export type Identity = {
  anonId: string;
  displayName: string;
  avatarColor: string;
  recoveryKey: string;
  statusLine: string;
  showOnline: boolean;
};

export function uid(prefix = "u"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

export function getIdentity(): Identity | null {
  try {
    const raw = localStorage.getItem("flashchat.identity.v1");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}
export function saveIdentity(id: Identity) {
  localStorage.setItem("flashchat.identity.v1", JSON.stringify(id));
}
export function ensureIdentity(name?: string): Identity {
  let id = getIdentity();
  if (id) {
    if (name && name.trim()) { id.displayName = name.trim().slice(0, 40); saveIdentity(id); }
    return id;
  }
  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  id = {
    anonId: uid("anon"),
    displayName: (name ?? "Guest").trim().slice(0, 40) || "Guest",
    avatarColor: color,
    recoveryKey: `RCV-${Math.random().toString(36).slice(2, 8).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    statusLine: "Hey there! I'm using FlashChat",
    showOnline: true,
  };
  saveIdentity(id);
  return id;
}
export function recoverIdentity(key: string, anonId: string, name: string): Identity {
  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  const id: Identity = {
    anonId: anonId.trim() || uid("anon"),
    displayName: name.trim().slice(0, 40) || "Recovered user",
    avatarColor: color,
    recoveryKey: key.trim(),
    statusLine: "",
    showOnline: true,
  };
  saveIdentity(id);
  return id;
}

export type LocalChatMeta = {
  code: string; // normalized no dash
  pretty: string;
  nickname?: string;
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
  lastReadAt?: number;
  draft?: string;
  joinedAt: number;
  unread?: number;
  lastMessagePreview?: string;
  lastMessageAt?: number;
};

const LIST_KEY = "flashchat.chats.v1";
export function getChatList(): LocalChatMeta[] {
  try {
    const raw = localStorage.getItem(LIST_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
export function saveChatList(list: LocalChatMeta[]) {
  localStorage.setItem(LIST_KEY, JSON.stringify(list));
}
export function upsertChatMeta(meta: LocalChatMeta) {
  const list = getChatList();
  const i = list.findIndex((c) => c.code === meta.code);
  if (i >= 0) list[i] = { ...list[i], ...meta };
  else list.unshift(meta);
  saveChatList(list);
}
export function removeChatMeta(code: string) {
  saveChatList(getChatList().filter((c) => c.code !== code));
}

export function normalizeCodeClient(raw: string): string {
  return (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
export function prettyCodeClient(normalized: string): string {
  if (normalized.length === 8) return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
  return normalized;
}

export function timeAgo(ts: number | string): string {
  const t = typeof ts === "string" ? new Date(ts).getTime() : ts;
  const diff = Date.now() - t;
  if (diff < 60_000) return "now";
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)}h`;
  if (diff < 7 * 86400_000) return `${Math.floor(diff / 86400_000)}d`;
  return new Date(t).toLocaleDateString();
}
export function formatClock(ts: number | string): string {
  const d = typeof ts === "string" ? new Date(ts) : new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
export function formatDateSep(ts: number | string): string {
  const d = typeof ts === "string" ? new Date(ts) : new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400_000);
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, yesterday)) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
export function formatBytes(n: number): string {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0; let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${u[i]}`;
}

export function playBeep(enabled: boolean) {
  if (!enabled) return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.type = "sine"; o.frequency.value = 880;
    g.gain.setValueAtTime(0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.start(); o.stop(ctx.currentTime + 0.36);
    setTimeout(() => ctx.close(), 500);
  } catch {}
}

// Offline queue
export type QueuedMsg = { id: string; code: string; content: string; kind: string; replyToId?: string | null; filePayload?: { url: string; name: string; size: number; mime: string } | null; createdAt: number };
export function getQueue(): QueuedMsg[] {
  try { return JSON.parse(localStorage.getItem("flashchat.queue.v1") ?? "[]"); } catch { return []; }
}
export function saveQueue(q: QueuedMsg[]) { localStorage.setItem("flashchat.queue.v1", JSON.stringify(q)); }
export function enqueue(q: QueuedMsg) { const arr = getQueue(); arr.push(q); saveQueue(arr); }
export function dequeue(id: string) { saveQueue(getQueue().filter((m) => m.id !== id)); }

// Profanity (tiny toggleable list)
const BAD = ["fuck", "shit", "bitch", "asshole", "bastard", "dick", "porn", "xxx"];
export function profanityFilter(text: string, enabled: boolean): string {
  if (!enabled) return text;
  let out = text;
  for (const w of BAD) {
    const re = new RegExp(`\\b${w}\\b`, "gi");
    out = out.replace(re, "*".repeat(w.length));
  }
  return out;
}
