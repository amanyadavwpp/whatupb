"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ensureIdentity, getIdentity, saveIdentity, getChatList, saveChatList, upsertChatMeta, removeChatMeta,
  normalizeCodeClient, prettyCodeClient, timeAgo, formatClock, formatDateSep, formatBytes, playBeep,
  getQueue, saveQueue, enqueue, dequeue, profanityFilter, type Identity, type LocalChatMeta, type QueuedMsg,
} from "@/lib/client-utils";
import { encryptText, decryptText, isEncryptedPayload } from "@/lib/e2ee";
import { renderRich, extractUrls, compressImage, fileIcon } from "@/lib/format-util";
import { t, type Lang } from "@/lib/i18n";

type ChatInfo = {
  id: string; code: string; name: string; type: string; hasPasscode?: boolean;
  maxMembers: number; expiresAt?: string | null; disappearingTimer: number;
  encrypted: boolean; approvalRequired: boolean; allowForward: boolean;
  noScreenshot: boolean; closed?: boolean; wallpaper: string; lastActivityAt?: string;
  memberCount?: number; lastMessage?: Msg | null;
};
type Reaction = { emoji: string; count: number; mine: boolean };
type Msg = {
  id: string; chatId: string; senderAnonId: string; senderName: string; senderColor: string;
  kind: string; content: string; replyToId?: string | null; forwarded?: boolean;
  editedAt?: string | null; deletedForEveryone?: boolean; fileUrl?: string | null;
  fileName?: string | null; fileSize?: number; fileMime?: string | null; thumbUrl?: string | null;
  durationSec?: number; waveform?: string; createdAt: string;
  reactions?: Reaction[]; seenBy?: { anonId: string; readAt: string }[];
  replyPreview?: { senderName: string; content: string; kind: string } | null;
};
type Member = { anonId: string; displayName: string; avatarColor: string; role: string; banned: boolean; online: boolean; lastSeenAt?: string; statusLine?: string };
type Settings = { theme: "light" | "dark" | "auto"; lang: Lang; notifSound: boolean; pushNotif: boolean; profanity: boolean; showOnline: boolean; wallpaper: string };

const EMOJIS = ["😀","😂","🥰","😎","😭","😡","👍","👎","🙏","🔥","🎉","❤️","💔","😮","🤔","👏","🙌","💯","✨","🥳","😴","🤯","🫡","👀","💩","🤝","🫶","😅","😇","🤣","😍","😘","🥺","😤","🤬","👋","✌️","🤞","🫵","🧠","🌹","🍀","⚡","💡","📌","⭐","✅","❌","🎧","📎"];
const WALLPAPERS = ["default","doodle","ocean","forest","sunset","midnight"];
const AVATAR_COLORS = ["#25D366","#34B7F1","#FF6B6B","#FFA502","#A55EEA","#26de81","#FD79A8","#00CEC9","#6C5CE7","#E17055"];

function Avatar({ name, color, size = 40 }: { name: string; color: string; size?: number }) {
  const initials = (name ?? "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
  return (
    <div className="flex shrink-0 items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, background: color, fontSize: size * 0.38 }} aria-hidden>
      {initials}
    </div>
  );
}
function Ticks({ mine, seenCount, totalMembers }: { mine: boolean; seenCount: number; totalMembers: number }) {
  if (!mine) return null;
  const seen = seenCount > 0;
  return (
    <span className={`ml-1 inline-flex items-center text-[11px] ${seen ? "text-sky-400" : "text-slate-400"}`} title={seen ? `Seen by ${seenCount}` : "Sent"}>
      {seen ? (
        <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor"><path d="M11.07.65 5.6 6.08.5 3.14l-.7.72L5.6 8.5l6.16-7.13z"/><path d="M15.57.65 10.1 6.08l-1.5-1.2-.7.72 2.2 1.92 6.17-7.13z" opacity=".9"/></svg>
      ) : (
        <svg width="14" height="11" viewBox="0 0 14 11" fill="currentColor"><path d="M10.07.65 4.6 6.08.5 3.14 0 3.86l4.6 4.64L10.77 1.37z"/></svg>
      )}
    </span>
  );
}

export default function FlashChat({ initialCode }: { initialCode?: string }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [onboardName, setOnboardName] = useState("");
  const [showOnboard, setShowOnboard] = useState(false);
  const [settings, setSettings] = useState<Settings>({ theme: "dark", lang: "en", notifSound: true, pushNotif: false, profanity: false, showOnline: true, wallpaper: "default" });
  const [chatMetas, setChatMetas] = useState<LocalChatMeta[]>([]);
  const [chatsInfo, setChatsInfo] = useState<Record<string, ChatInfo>>({});
  const [activeCode, setActiveCode] = useState<string>(""); // normalized
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [globalResults, setGlobalResults] = useState<any[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [typing, setTyping] = useState<{ anonId: string; name: string }[]>([]);
  const [input, setInput] = useState("");
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState<string | null>(null);
  const [createdChat, setCreatedChat] = useState<{ code: string; pretty: string } | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joinPass, setJoinPass] = useState("");
  const [newMessagesDivider, setNewMessagesDivider] = useState<string | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [linkPreviews, setLinkPreviews] = useState<Record<string, any>>({});
  const [decrypted, setDecrypted] = useState<Record<string, string>>({});
  const [starredIds, setStarredIds] = useState<string[]>([]);
  const [chatPasscodes, setChatPasscodes] = useState<Record<string, string>>({});
  const [pendingApproval, setPendingApproval] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [offline, setOffline] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<Msg | null>(null);
  const [galleryIdx, setGalleryIdx] = useState<number | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [showCalls, setShowCalls] = useState(false);
  const [incomingCall, setIncomingCall] = useState<any | null>(null);
  const [showPinnedOnly, setShowPinnedOnly] = useState(false);
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  const [seenByFor, setSeenByFor] = useState<{ id: string; list: any[] } | null>(null);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const activeRef = useRef(activeCode);
  const identityRef = useRef<Identity | null>(null);
  const lastReadRef = useRef<string>("");
  const pollFailRef = useRef(0);
  const typingTimeout = useRef<any>(null);
  const xhrRefs = useRef<Record<string, XMLHttpRequest>>({});
  activeRef.current = activeCode;
  identityRef.current = identity;

  // ---------- init ----------
  useEffect(() => {
    const id = getIdentity();
    if (!id) setShowOnboard(true);
    else setIdentity(id);
    try {
      const s = JSON.parse(localStorage.getItem("flashchat.settings.v1") ?? "{}");
      setSettings((p) => ({ ...p, ...s }));
    } catch {}
    try { setBlocked(JSON.parse(localStorage.getItem("flashchat.blocked.v1") ?? "[]")); } catch {}
    try { setChatPasscodes(JSON.parse(sessionStorage.getItem("flashchat.passcodes.v1") ?? "{}")); } catch {}
    setChatMetas(getChatList());
    const on = () => setOffline(!navigator.onLine);
    window.addEventListener("online", on); window.addEventListener("offline", on);
    setOffline(!navigator.onLine);
    if (initialCode) {
      const n = normalizeCodeClient(initialCode);
      if (n) { setJoinCodeInput(n); setShowJoin(true); }
    }
    // keyboard shortcuts
    const kh = (e: KeyboardEvent) => {
      if (e.key === "/" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); (document.getElementById("sidebar-search") as HTMLInputElement)?.focus(); }
      if (e.key === "Escape") { setShowEmoji(false); setReplyTo(null); setEditing(null); setShowMenu(false); setGalleryIdx(null); }
    };
    window.addEventListener("keydown", kh);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", on); window.removeEventListener("keydown", kh); };
  }, [initialCode]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", settings.theme === "dark" || (settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches));
    localStorage.setItem("flashchat.settings.v1", JSON.stringify(settings));
  }, [settings]);

  useEffect(() => { localStorage.setItem("flashchat.blocked.v1", JSON.stringify(blocked)); }, [blocked]);

  // ---------- chat list sync ----------
  const refreshChatsInfo = useCallback(async () => {
    const metas = getChatList();
    if (metas.length === 0) return;
    try {
      const res = await fetch(`/api/chats?codes=${metas.map((m) => m.code).join(",")}`);
      const data = await res.json();
      const map: Record<string, ChatInfo> = {};
      for (const c of data.chats ?? []) map[c.code] = c;
      setChatsInfo(map);
      // update previews
      setChatMetas((prev) => {
        let changed = false;
        const next = prev.map((m) => {
          const info = map[m.code];
          if (!info?.lastMessage) return m;
          const lm = info.lastMessage as Msg;
          const preview = lm.deletedForEveryone ? "🚫 Deleted message" : lm.kind !== "text" ? `${fileIcon(lm.fileName ?? "")} ${lm.fileName ?? lm.kind}` : (lm.content ?? "").slice(0, 80);
          const at = new Date(lm.createdAt).getTime();
          if (m.lastMessagePreview !== preview || m.lastMessageAt !== at) { changed = true; return { ...m, lastMessagePreview: preview, lastMessageAt: at }; }
          return m;
        });
        if (changed) saveChatList(next);
        return changed ? next : prev;
      });
    } catch {}
  }, []);

  useEffect(() => { refreshChatsInfo(); const t = setInterval(refreshChatsInfo, 10000); return () => clearInterval(t); }, [refreshChatsInfo, chatMetas.length]);

  // ---------- active chat switching ----------
  const openChat = useCallback((code: string) => {
    const n = normalizeCodeClient(code);
    setActiveCode(n);
    setMobileChatOpen(true);
    setMessages([]); setHasMore(true); setReplyTo(null); setEditing(null);
    setNewMessagesDivider(null); setLinkPreviews({}); setDecrypted({});
    const metas = getChatList();
    const meta = metas.find((m) => m.code === n);
    setInput(meta?.draft ?? "");
    setPendingApproval(false);
    lastReadRef.current = "";
  }, []);

  // ---------- fetch messages ----------
  const fetchMessages = useCallback(async (mode: "initial" | "poll" | "more" = "poll") => {
    const code = activeRef.current;
    const me = identityRef.current;
    if (!code || !me) return;
    try {
      if (mode === "initial") setLoadingMsgs(true);
      if (mode === "more") setLoadingMore(true);
      let url = `/api/chats/${code}/messages?limit=40&anonId=${me.anonId}`;
      if (mode === "more" && messages.length > 0) url += `&before=${encodeURIComponent(messages[0].createdAt)}`;
      if (mode === "poll" && messages.length > 0) url += `&after=${encodeURIComponent(messages[messages.length - 1].createdAt)}`;
      const res = await fetch(url);
      if (!res.ok) { if (mode === "initial") setLoadingMsgs(false); if (mode === "more") setLoadingMore(false); return; }
      const data = await res.json();
      const incoming: Msg[] = data.messages ?? [];
      pollFailRef.current = 0; setReconnecting(false);
      if (mode === "more") {
        setMessages((p) => [...incoming, ...p]);
        setHasMore(data.hasMore);
      } else if (mode === "initial") {
        setMessages(incoming);
        setHasMore(data.hasMore);
        setTimeout(scrollToBottom, 100);
        // mark read
        markRead(incoming.slice(-15).map((m) => m.id));
      } else {
        if (incoming.length > 0) {
          // filter blocked
          const bl = JSON.parse(localStorage.getItem("flashchat.blocked.v1") ?? "[]") as string[];
          const fresh = incoming.filter((m) => !bl.includes(m.senderAnonId));
          if (fresh.length > 0) {
            const firstNewId = fresh[0].id;
            setMessages((p) => {
              const ids = new Set(p.map((m) => m.id));
              const add = fresh.filter((m) => !ids.has(m.id));
              if (add.length === 0) return p;
              // unread divider
              if (document.hidden || showScrollBtn) setNewMessagesDivider((d) => d ?? firstNewId);
              return [...p, ...add];
            });
            // notify
            const last = fresh[fresh.length - 1];
            if (last.senderAnonId !== me.anonId) {
              if (!document.hidden || true) {
                handleIncomingNotify(last);
              }
            }
            markRead(fresh.map((m) => m.id));
            // auto scroll if near bottom
            const el = scrollRef.current;
            if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 300) setTimeout(scrollToBottom, 80);
          }
        }
        // check edits/deletes via full refresh occasionally? rely on SSE events below
      }
    } catch {
      pollFailRef.current++;
      if (pollFailRef.current > 2) setReconnecting(true);
    } finally {
      setLoadingMsgs(false); setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, showScrollBtn]);

  const markRead = useCallback(async (ids: string[]) => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me || ids.length === 0) return;
    try { await fetch(`/api/chats/${code}/read`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me.anonId, messageIds: ids }) }); } catch {}
    // update local unread
    const n = normalizeCodeClient(code);
    upsertChatMeta({ code: n, pretty: prettyCodeClient(n), unread: 0, lastReadAt: Date.now(), joinedAt: Date.now() });
  }, []);

  const handleIncomingNotify = useCallback((m: Msg) => {
    const me = identityRef.current;
    if (!me || m.senderAnonId === me.anonId) return;
    const code = activeRef.current;
    const metas = getChatList();
    const meta = metas.find((x) => x.code === code);
    // unread++
    if (document.hidden || activeRef.current !== code || true) {
      // increment unread if not viewing bottom? keep simple: if message not mine and chat not focused increment
    }
    playBeep(settings.notifSound);
    // mention?
    const mentioned = me && m.content.includes(`@${me.displayName}`);
    if (settings.pushNotif && "Notification" in window && Notification.permission === "granted") {
      try { new Notification(`${m.senderName} • ${prettyCodeClient(code)}`, { body: (m.content ?? "").slice(0, 120), icon: "/icon.svg" }); } catch {}
    }
    void mentioned;
  }, [settings.notifSound, settings.pushNotif]);

  // initial load + poll
  useEffect(() => {
    if (!activeCode || !identity) return;
    fetchMessages("initial");
    fetchMembers();
    fetchStarred();
    const t = setInterval(() => fetchMessages("poll"), 2500);
    const t2 = setInterval(fetchTypingPresence, 3000);
    fetchTypingPresence();
    presenceHeartbeat();
    const hb = setInterval(presenceHeartbeat, 15000);
    return () => { clearInterval(t); clearInterval(t2); clearInterval(hb); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCode, identity]);

  // SSE for active chat
  useEffect(() => {
    if (!activeCode) return;
    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/chats/${activeCode}/events`);
      es.onmessage = (e) => {
        try {
          const ev = JSON.parse(e.data);
          if (ev.type === "message" || ev.type === "message-edited" || ev.type === "message-deleted" || ev.type === "reaction" || ev.type === "read") {
            fetchMessages("poll");
            if (ev.type !== "message") fullRefreshActive();
          }
          if (ev.type === "typing") fetchTypingPresence();
          if (ev.type === "chat-updated") refreshChatsInfo();
          if (ev.type === "call" && ev.data?.event === "incoming") {
            const call = ev.data.call;
            if (call && call.callerAnonId !== identityRef.current?.anonId) setIncomingCall(call);
          }
          if (ev.type === "member-joined" || ev.type === "member-left") { fetchMembers(); fetchMessages("poll"); }
        } catch {}
      };
      es.onerror = () => { setReconnecting(true); };
      es.onopen = () => setReconnecting(false);
    } catch {}
    return () => { try { es?.close(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCode]);

  const fullRefreshActive = useCallback(async () => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    try {
      const res = await fetch(`/api/chats/${code}/messages?limit=60&anonId=${me.anonId}`);
      const data = await res.json();
      if (res.ok) setMessages(data.messages ?? []);
    } catch {}
  }, []);

  const fetchMembers = useCallback(async () => {
    const code = activeRef.current;
    if (!code) return;
    try {
      const res = await fetch(`/api/chats/${code}/members`);
      const data = await res.json();
      if (res.ok) { setMembers(data.members ?? []); setOnlineCount(data.onlineCount ?? 0); }
    } catch {}
  }, []);

  const fetchTypingPresence = useCallback(async () => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code) return;
    try {
      const [ty, pr] = await Promise.all([
        fetch(`/api/chats/${code}/typing`).then((r) => r.json()).catch(() => ({ typing: [] })),
        fetch(`/api/chats/${code}/presence`).then((r) => r.json()).catch(() => ({ online: [], count: 0 })),
      ]);
      setTyping((ty.typing ?? []).filter((x: any) => x.anonId !== me?.anonId));
      setOnlineCount(pr.count ?? 0);
    } catch {}
  }, []);

  const presenceHeartbeat = useCallback(async () => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me || !settings.showOnline) return;
    try { await fetch(`/api/chats/${code}/presence`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me.anonId, name: me.displayName, color: me.avatarColor }) }); } catch {}
  }, [settings.showOnline]);

  const fetchStarred = useCallback(async () => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    try {
      const res = await fetch(`/api/chats/${code}/messages/any/star?anonId=${me.anonId}`.replace("/any", `/${messages[0]?.id ?? "any"}`));
      // fallback: use dedicated endpoint
      const r2 = await fetch(`/api/chats/${code}/messages/${messages[0]?.id ?? "00000000-0000-0000-0000-000000000000"}/star?anonId=${me.anonId}`).catch(() => null);
      void r2; void res;
    } catch {}
    // simpler: collect from localStorage per user
    try { setStarredIds(JSON.parse(localStorage.getItem(`flashchat.stars.${code}.${me.anonId}`) ?? "[]")); } catch { setStarredIds([]); }
  }, [messages]);

  // ---------- drafts ----------
  useEffect(() => {
    if (!activeCode) return;
    const t = setTimeout(() => {
      upsertChatMeta({ code: activeCode, pretty: prettyCodeClient(activeCode), draft: input, joinedAt: Date.now() });
    }, 400);
    return () => clearTimeout(t);
  }, [input, activeCode]);

  // ---------- scroll ----------
  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setShowScrollBtn(false); setNewMessagesDivider(null);
  }, []);
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 250;
    setShowScrollBtn(!nearBottom);
    if (el.scrollTop < 120 && hasMore && !loadingMore && messages.length > 0) fetchMessages("more");
    if (nearBottom) setNewMessagesDivider(null);
  }, [hasMore, loadingMore, messages.length, fetchMessages]);

  // ---------- typing emit ----------
  const emitTyping = useCallback(() => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    if (typingTimeout.current) return;
    fetch(`/api/chats/${code}/typing`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me.anonId, name: me.displayName }) }).catch(() => {});
    typingTimeout.current = setTimeout(() => { typingTimeout.current = null; }, 3000);
  }, []);

  // ---------- E2EE decrypt ----------
  useEffect(() => {
    const code = activeCode; const me = identity;
    if (!code || !me || messages.length === 0) return;
    const info = chatsInfo[code];
    if (!info?.encrypted) return;
    const pass = chatPasscodes[code] ?? code;
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const m of messages) {
        if (isEncryptedPayload(m.content) && !decrypted[m.id]) {
          const pt = await decryptText(m.content, code, pass);
          if (pt) next[m.id] = pt;
          else next[m.id] = "🔒 Couldn't decrypt (wrong passcode?)";
        }
      }
      if (!cancelled && Object.keys(next).length) setDecrypted((p) => ({ ...p, ...next }));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, activeCode, chatsInfo]);

  const displayContent = useCallback((m: Msg): string => {
    if (m.deletedForEveryone) return "";
    if (decrypted[m.id]) return decrypted[m.id];
    if (isEncryptedPayload(m.content)) return "🔒 Encrypted message…";
    return profanityFilter(m.content ?? "", settings.profanity);
  }, [decrypted, settings.profanity]);

  // ---------- link previews ----------
  useEffect(() => {
    for (const m of messages.slice(-12)) {
      const text = displayContent(m);
      const urls = extractUrls(text);
      if (urls[0] && !linkPreviews[m.id]) {
        fetch(`/api/preview?url=${encodeURIComponent(urls[0])}`).then((r) => r.json()).then((d) => {
          if (!d.error) setLinkPreviews((p) => ({ ...p, [m.id]: d }));
        }).catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  // ---------- send ----------
  const sendText = useCallback(async (override?: string, filePayload?: { url: string; name: string; size: number; mime: string } | null, kindOverride?: string) => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    const raw = (override ?? input).trim();
    const kind = kindOverride ?? "text";
    if (!raw && !filePayload) return;
    if (editing) {
      try {
        await fetch(`/api/chats/${code}/messages/${editing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me.anonId, content: raw }) });
        setEditing(null); setInput(""); fullRefreshActive();
      } catch {}
      return;
    }
    let content = raw;
    const info = chatsInfo[code];
    if (info?.encrypted && kind === "text") {
      try { content = await encryptText(raw, code, chatPasscodes[code] ?? code); } catch {}
    }
    // offline queue
    if (!navigator.onLine) {
      enqueue({ id: `q_${Date.now()}`, code, content: raw, kind, replyToId: replyTo?.id ?? null, filePayload, createdAt: Date.now() });
      setInput(""); setReplyTo(null);
      return;
    }
    try {
      const res = await fetch(`/api/chats/${code}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          anonId: me.anonId, content, kind,
          replyToId: replyTo?.id ?? null,
          fileUrl: filePayload?.url ?? null, fileName: filePayload?.name ?? null,
          fileSize: filePayload?.size ?? 0, fileMime: filePayload?.mime ?? null,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d.error ?? "Send failed");
        return;
      }
      setInput(""); setReplyTo(null);
      upsertChatMeta({ code, pretty: prettyCodeClient(code), draft: "", joinedAt: Date.now() });
      await fetchMessages("poll");
      setTimeout(scrollToBottom, 80);
    } catch { enqueue({ id: `q_${Date.now()}`, code, content: raw, kind, replyToId: replyTo?.id ?? null, filePayload, createdAt: Date.now() }); }
  }, [input, editing, replyTo, chatsInfo, chatPasscodes, fetchMessages, scrollToBottom, fullRefreshActive]);

  // flush offline queue on reconnect
  useEffect(() => {
    if (offline) return;
    const q = getQueue();
    if (q.length === 0 || !identity) return;
    (async () => {
      for (const item of q) {
        try {
          const info = chatsInfo[item.code];
          let content = item.content;
          if (info?.encrypted) { try { content = await encryptText(item.content, item.code, chatPasscodes[item.code] ?? item.code); } catch {} }
          await fetch(`/api/chats/${item.code}/messages`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ anonId: identity.anonId, content, kind: item.kind, replyToId: item.replyToId, fileUrl: item.filePayload?.url ?? null, fileName: item.filePayload?.name ?? null, fileSize: item.filePayload?.size ?? 0, fileMime: item.filePayload?.mime ?? null }),
          });
          dequeue(item.id);
        } catch {}
      }
      if (activeCode) fetchMessages("poll");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, identity]);

  // ---------- uploads ----------
  const uploadFiles = useCallback(async (files: FileList | File[]) => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    const arr = Array.from(files).slice(0, 5);
    for (const f of arr) {
      if (f.size > 25 * 1024 * 1024) { alert(`${f.name}: exceeds 25 MB`); continue; }
      const blockedExt = [".exe", ".msi", ".bat", ".cmd", ".com", ".scr", ".ps1", ".dll", ".sh"];
      if (blockedExt.some((e) => f.name.toLowerCase().endsWith(e))) { alert(`${f.name}: executables blocked by scan`); continue; }
      const upId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setUploadProgress((p) => ({ ...p, [upId]: 0 }));
      try {
        let toUpload: File | Blob = f;
        let mime = f.type;
        // compress images
        if (f.type.startsWith("image/") && f.size > 400 * 1024) {
          try {
            const { blob } = await compressImage(f, 1600, 0.82);
            toUpload = new File([blob], f.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" });
            mime = "image/jpeg";
          } catch {}
        }
        const fd = new FormData();
        fd.append("file", toUpload as File, f.name);
        const xhr = new XMLHttpRequest();
        xhrRefs.current[upId] = xhr;
        const url: string = await new Promise((resolve, reject) => {
          xhr.upload.onprogress = (e) => { if (e.lengthComputable) setUploadProgress((p) => ({ ...p, [upId]: Math.round((e.loaded / e.total) * 100) })); };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try { resolve(JSON.parse(xhr.responseText).url); } catch { reject(new Error("bad response")); }
            } else { try { reject(new Error(JSON.parse(xhr.responseText).error ?? "upload failed")); } catch { reject(new Error("upload failed")); } }
          };
          xhr.onerror = () => reject(new Error("network"));
          xhr.onabort = () => reject(new Error("cancelled"));
          xhr.open("POST", "/api/upload");
          xhr.send(fd);
        });
        setUploadProgress((p) => { const n = { ...p }; delete n[upId]; return n; });
        const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "file";
        await sendText(f.name, { url, name: f.name, size: f.size, mime }, kind);
      } catch (e: any) {
        setUploadProgress((p) => { const n = { ...p }; delete n[upId]; return n; });
        if (e?.message !== "cancelled") alert(`Upload failed for ${f.name}: ${e?.message ?? "error"}`);
      }
    }
  }, [sendText]);

  // ---------- onboarding / create / join ----------
  const doOnboard = useCallback(() => {
    const name = onboardName.trim().slice(0, 40) || "Guest";
    const id = ensureIdentity(name);
    setIdentity(id); setShowOnboard(false);
  }, [onboardName]);

  const [newForm, setNewForm] = useState({ name: "", type: "group" as "group" | "dm", passcode: "", maxMembers: 50, expiry: "never", disappearing: 0, encrypted: false, approval: false, allowForward: true, noScreenshot: false, wallpaper: "default" });
  const createChat = useCallback(async () => {
    const me = identityRef.current;
    if (!me) return;
    try {
      const res = await fetch("/api/chats", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newForm.name.trim() || `${me.displayName}'s chat`,
          type: newForm.type, passcode: newForm.passcode || undefined,
          maxMembers: newForm.maxMembers, expiry: newForm.expiry,
          disappearingTimer: newForm.disappearing, encrypted: newForm.encrypted,
          approvalRequired: newForm.approval, allowForward: newForm.allowForward,
          noScreenshot: newForm.noScreenshot, wallpaper: newForm.wallpaper,
          creatorAnonId: me.anonId, creatorName: me.displayName, creatorColor: me.avatarColor,
        }),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error ?? "Create failed"); return; }
      const code: string = data.chat.code;
      const norm = normalizeCodeClient(code);
      if (newForm.passcode) {
        const mp = { ...chatPasscodes, [norm]: newForm.passcode };
        setChatPasscodes(mp); sessionStorage.setItem("flashchat.passcodes.v1", JSON.stringify(mp));
      }
      upsertChatMeta({ code: norm, pretty: prettyCodeClient(norm), joinedAt: Date.now() });
      setChatMetas(getChatList());
      await refreshChatsInfo();
      setShowNew(false);
      setCreatedChat({ code: norm, pretty: prettyCodeClient(norm) });
      openChat(norm);
    } catch { alert("Create failed"); }
  }, [newForm, chatPasscodes, openChat, refreshChatsInfo]);

  const joinChat = useCallback(async (codeOverride?: string) => {
    const me = identityRef.current;
    if (!me) return;
    const raw = codeOverride ?? joinCodeInput;
    const norm = normalizeCodeClient(raw);
    if (norm.length < 4) { alert("Enter a valid code"); return; }
    try {
      const res = await fetch(`/api/chats/${norm}/join`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anonId: me.anonId, displayName: me.displayName, avatarColor: me.avatarColor, passcode: joinPass || undefined }),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error ?? "Join failed"); return; }
      if (data.pending) {
        setPendingApproval(true);
        upsertChatMeta({ code: norm, pretty: prettyCodeClient(norm), joinedAt: Date.now() });
        setChatMetas(getChatList());
        setShowJoin(false);
        alert("Join request sent — waiting for creator approval.");
        return;
      }
      if (joinPass) {
        const mp = { ...chatPasscodes, [norm]: joinPass };
        setChatPasscodes(mp); sessionStorage.setItem("flashchat.passcodes.v1", JSON.stringify(mp));
      }
      upsertChatMeta({ code: norm, pretty: prettyCodeClient(norm), joinedAt: Date.now() });
      setChatMetas(getChatList());
      await refreshChatsInfo();
      setShowJoin(false); setJoinCodeInput(""); setJoinPass("");
      openChat(norm);
    } catch { alert("Join failed"); }
  }, [joinCodeInput, joinPass, chatPasscodes, openChat, refreshChatsInfo]);

  // ---------- message actions ----------
  const toggleReaction = useCallback(async (msgId: string, emoji: string) => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    try {
      await fetch(`/api/chats/${code}/messages/${msgId}/react`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me.anonId, emoji }) });
      fullRefreshActive();
    } catch {}
  }, [fullRefreshActive]);

  const toggleStar = useCallback(async (msgId: string) => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    try {
      await fetch(`/api/chats/${code}/messages/${msgId}/star`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me.anonId }) });
      const key = `flashchat.stars.${code}.${me.anonId}`;
      const cur: string[] = JSON.parse(localStorage.getItem(key) ?? "[]");
      const next = cur.includes(msgId) ? cur.filter((x) => x !== msgId) : [...cur, msgId];
      localStorage.setItem(key, JSON.stringify(next));
      setStarredIds(next);
    } catch {}
  }, [activeCode, identity]);

  const deleteMsg = useCallback(async (m: Msg, mode: "me" | "everyone") => {
    const code = activeRef.current; const me = identityRef.current;
    if (!code || !me) return;
    if (!confirm(mode === "everyone" ? "Delete for everyone?" : "Delete for me?")) return;
    try {
      await fetch(`/api/chats/${code}/messages/${m.id}?mode=${mode}&anonId=${me.anonId}`, { method: "DELETE" });
      fullRefreshActive();
    } catch {}
  }, [fullRefreshActive]);

  const forwardTo = useCallback(async (targetCode: string) => {
    const me = identityRef.current;
    if (!me || !forwardMsg) return;
    const info = chatsInfo[targetCode];
    let content = forwardMsg.kind === "text" ? (decrypted[forwardMsg.id] ?? forwardMsg.content) : (forwardMsg.content ?? forwardMsg.fileName ?? "");
    if (info?.encrypted && forwardMsg.kind === "text") { try { content = await encryptText(content, targetCode, chatPasscodes[targetCode] ?? targetCode); } catch {} }
    try {
      await fetch(`/api/chats/${targetCode}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          anonId: me.anonId, content, kind: forwardMsg.kind, forwarded: true,
          fileUrl: forwardMsg.fileUrl, fileName: forwardMsg.fileName, fileSize: forwardMsg.fileSize, fileMime: forwardMsg.fileMime,
        }),
      });
      setForwardMsg(null);
      alert(`Forwarded to ${prettyCodeClient(targetCode)}`);
    } catch { alert("Forward failed"); }
  }, [forwardMsg, decrypted, chatsInfo, chatPasscodes]);

  // ---------- global search ----------
  useEffect(() => {
    if (sidebarSearch.trim().length < 2) { setGlobalResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const codes = getChatList().map((m) => m.code).join(",");
        const res = await fetch(`/api/search?q=${encodeURIComponent(sidebarSearch.trim())}&codes=${codes}`);
        const data = await res.json();
        setGlobalResults(data.results ?? []);
      } catch {}
    }, 400);
    return () => clearTimeout(t);
  }, [sidebarSearch]);

  // ---------- tab title unread ----------
  const totalUnread = useMemo(() => chatMetas.reduce((a, m) => a + (m.unread ?? 0), 0), [chatMetas]);
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) FlashChat` : "FlashChat — rooms by code";
  }, [totalUnread]);

  // ---------- filtered sidebar ----------
  const visibleChats = useMemo(() => {
    let list = [...chatMetas];
    if (!showArchived) list = list.filter((c) => !c.archived);
    else list = list.filter((c) => c.archived);
    if (sidebarSearch.trim()) {
      const q = sidebarSearch.toLowerCase();
      list = list.filter((c) => {
        const info = chatsInfo[c.code];
        return (c.nickname ?? info?.name ?? "").toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.pretty.toLowerCase().includes(q) || (c.lastMessagePreview ?? "").toLowerCase().includes(q);
      });
    }
    list.sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return (b.lastMessageAt ?? b.joinedAt) - (a.lastMessageAt ?? a.joinedAt);
    });
    return list;
  }, [chatMetas, chatsInfo, sidebarSearch, showArchived]);

  const activeInfo = activeCode ? chatsInfo[activeCode] : null;
  const activeMeta = chatMetas.find((m) => m.code === activeCode);
  const gallery = useMemo(() => messages.filter((m) => m.kind === "image" && m.fileUrl && !m.deletedForEveryone), [messages]);
  const mediaFiles = useMemo(() => messages.filter((m) => ["image", "video", "audio", "file"].includes(m.kind) && !m.deletedForEveryone).reverse(), [messages]);
  const linkMsgs = useMemo(() => messages.filter((m) => m.kind === "text" && extractUrls(displayContent(m)).length > 0 && !m.deletedForEveryone).reverse().slice(0, 30), [messages, displayContent]);
  const pinnedMsg = useMemo(() => {
    if (!activeInfo) return null;
    // find pinned via info? we fetch pinned separately? use messages find by pinnedMessageId — need to fetch chat detail
    return null;
  }, [activeInfo]);
  void pinnedMsg;

  const updateMeta = (code: string, patch: Partial<LocalChatMeta>) => {
    const list = getChatList().map((m) => (m.code === code ? { ...m, ...patch } : m));
    saveChatList(list); setChatMetas(list);
  };

  const leaveChat = async (code: string, deleteLocalOnly = false) => {
    const me = identityRef.current;
    if (!me) return;
    if (!confirm(deleteLocalOnly ? "Remove from list? (history stays on server)" : "Leave this chat?")) return;
    if (!deleteLocalOnly) {
      try { await fetch(`/api/chats/${code}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave", anonId: me.anonId }) }); } catch {}
    }
    removeChatMeta(code);
    setChatMetas(getChatList());
    if (activeCode === code) { setActiveCode(""); setMessages([]); setMobileChatOpen(false); }
  };

  const exportChat = async (format: "txt" | "json") => {
    if (!activeCode) return;
    setExporting(true);
    try {
      const me = identityRef.current!;
      const res = await fetch(`/api/chats/${activeCode}/messages?limit=100&anonId=${me.anonId}`);
      const data = await res.json();
      const msgs: Msg[] = data.messages ?? [];
      if (format === "json") {
        const blob = new Blob([JSON.stringify({ code: activeCode, exportedAt: new Date().toISOString(), messages: msgs }, null, 2)], { type: "application/json" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `flashchat-${activeCode}.json`; a.click();
      } else {
        const lines = msgs.map((m) => `[${new Date(m.createdAt).toLocaleString()}] ${m.senderName}: ${m.deletedForEveryone ? "(deleted)" : (m.content ?? "")}${m.fileName ? ` [${m.fileName}]` : ""}`);
        const blob = new Blob([lines.join("\n")], { type: "text/plain" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `flashchat-${activeCode}.txt`; a.click();
      }
    } finally { setExporting(false); }
  };

  // ---------- render helpers ----------
  const renderMessageHtml = (m: Msg) => {
    const text = displayContent(m);
    return renderRich(text, identity?.displayName ?? "");
  };

  const filteredMessages = useMemo(() => {
    let list = messages;
    if (showStarredOnly) list = list.filter((m) => starredIds.includes(m.id));
    return list;
  }, [messages, showStarredOnly]);

  // group by date
  const grouped = useMemo(() => {
    const out: { date: string; items: Msg[] }[] = [];
    let cur = "";
    for (const m of filteredMessages) {
      const d = formatDateSep(m.createdAt);
      if (d !== cur) { cur = d; out.push({ date: d, items: [m] }); }
      else out[out.length - 1].items.push(m);
    }
    return out;
  }, [filteredMessages]);

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-[#efeae2] dark:bg-[#0b141a]">
      {/* ===== Sidebar ===== */}
      <aside className={`flex w-full flex-col border-r border-black/10 bg-white md:w-[360px] lg:w-[400px] dark:border-white/10 dark:bg-[#111b21] ${mobileChatOpen ? "hidden md:flex" : "flex"}`} aria-label="Chat list">
        <div className="safe-top flex items-center gap-2 bg-[#f0f2f5] px-3 py-2 dark:bg-[#202c33]">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00a884] text-lg font-bold text-white">⚡</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-bold">FlashChat</div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">rooms by code • no login {offline ? "• offline" : reconnecting ? "• reconnecting…" : ""}</div>
          </div>
          <button onClick={() => setShowNew(true)} className="rounded-full bg-[#00a884] px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-[#008069]" aria-label="New chat">{t(settings.lang, "newChat")} +</button>
          <button onClick={() => setShowJoin(true)} className="rounded-full border border-[#00a884] px-3 py-1.5 text-[13px] font-semibold text-[#008069] dark:text-emerald-300" aria-label="Join chat">{t(settings.lang, "joinChat")}</button>
          <button onClick={() => setShowSettings(true)} className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Settings">⚙️</button>
        </div>
        <div className="border-b border-black/5 p-2 dark:border-white/5">
          <div className="flex items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 py-1.5 dark:bg-[#202c33]">
            <span aria-hidden>🔍</span>
            <input id="sidebar-search" value={sidebarSearch} onChange={(e) => setSidebarSearch(e.target.value)} placeholder={t(settings.lang, "search")} className="w-full bg-transparent text-[14px] outline-none placeholder:text-slate-500" aria-label="Search" />
            {sidebarSearch && <button onClick={() => { setSidebarSearch(""); setGlobalResults([]); }} aria-label="Clear">✕</button>}
          </div>
          <div className="mt-1 flex items-center gap-2 px-1 text-[12px]">
            <button onClick={() => setShowArchived(false)} className={`rounded-full px-2 py-0.5 ${!showArchived ? "bg-[#00a884] text-white" : "bg-black/5 dark:bg-white/10"}`}>{t(settings.lang, "chats")}</button>
            <button onClick={() => setShowArchived(true)} className={`rounded-full px-2 py-0.5 ${showArchived ? "bg-[#00a884] text-white" : "bg-black/5 dark:bg-white/10"}`}>📦 {t(settings.lang, "archived")}</button>
            <span className="ml-auto text-slate-500">{visibleChats.length}</span>
          </div>
        </div>
        {/* global search results */}
        {globalResults.length > 0 && (
          <div className="max-h-44 overflow-y-auto border-b border-black/10 bg-amber-50 p-2 text-[13px] dark:border-white/10 dark:bg-white/5">
            <div className="px-1 pb-1 font-semibold">🌍 Global matches ({globalResults.length})</div>
            {globalResults.slice(0, 8).map((r: any) => (
              <button key={r.id} onClick={() => { openChat(r.chatCode); setSidebarSearch(""); setGlobalResults([]); }} className="block w-full truncate rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10">
                <b>{r.chatName}</b> • {r.senderName}: {r.content}
              </button>
            ))}
          </div>
        )}
        <div className="chat-scroll flex-1 overflow-y-auto">
          {visibleChats.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
              <div className="text-6xl">💬</div>
              <div className="font-bold">No chats yet</div>
              <p className="max-w-[260px] text-[13px] text-slate-500">Create a room and share the code, or join with a code / link / QR. Everything is instant, no login.</p>
              <div className="flex gap-2">
                <button onClick={() => setShowNew(true)} className="rounded-full bg-[#00a884] px-4 py-2 text-[14px] font-semibold text-white">+ New chat</button>
                <button onClick={() => setShowJoin(true)} className="rounded-full border border-[#00a884] px-4 py-2 text-[14px] font-semibold">Join</button>
              </div>
              <div className="mt-2 flex gap-3 text-[12px] text-slate-500">
                <a href="/docs" className="underline">Setup & API docs</a>
                <a href="/admin" className="underline">Admin</a>
                <a href="/privacy" className="underline">Privacy</a>
              </div>
            </div>
          ) : visibleChats.map((m) => {
            const info = chatsInfo[m.code];
            const name = m.nickname ?? info?.name ?? m.pretty;
            const isActive = activeCode === m.code;
            return (
              <div key={m.code} className={`group relative flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-black/[0.04] dark:hover:bg-white/5 ${isActive ? "bg-black/[0.05] dark:bg-white/10" : ""}`} onClick={() => openChat(m.code)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && openChat(m.code)} aria-label={`Open ${name}`}>
                <div className="relative">
                  <Avatar name={name} color={info ? "#00a884" : "#8696a0"} size={46} />
                  {m.pinned && <span className="absolute -right-1 -top-1 rounded-full bg-slate-700 px-1 text-[10px] text-white" title="Pinned">📌</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-[15px] font-medium">{name}</span>
                    {m.muted && <span title="Muted">🔇</span>}
                    {info?.encrypted && <span title="Encrypted">🔒</span>}
                    <span className="ml-auto shrink-0 text-[11px] text-slate-500">{m.lastMessageAt ? timeAgo(m.lastMessageAt) : ""}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] text-slate-500 dark:text-slate-400">{m.lastMessagePreview ?? m.pretty}</span>
                    {(m.unread ?? 0) > 0 && <span className="ml-auto shrink-0 rounded-full bg-[#00a884] px-1.5 py-0.5 text-[11px] font-bold text-white">{m.unread}</span>}
                  </div>
                  <div className="truncate text-[11px] text-slate-400">{m.pretty} {info?.hasPasscode ? "• 🔑" : ""} {info?.type === "dm" ? "• 1-to-1" : ""}</div>
                </div>
                <button onClick={(e) => { e.stopPropagation(); setShowChatMenu(showChatMenu === m.code ? null : m.code); }} className="rounded p-1 opacity-0 group-hover:opacity-100" aria-label="Chat options">⋮</button>
                {showChatMenu === m.code && (
                  <div className="absolute right-2 top-12 z-30 w-52 rounded-xl border border-black/10 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-[#233138]" onClick={(e) => e.stopPropagation()}>
                    {[
                      { l: m.pinned ? "Unpin" : "📌 Pin", fn: () => updateMeta(m.code, { pinned: !m.pinned }) },
                      { l: m.muted ? "🔔 Unmute" : "🔇 Mute", fn: () => updateMeta(m.code, { muted: !m.muted }) },
                      { l: m.archived ? "📤 Unarchive" : "📦 Archive", fn: () => updateMeta(m.code, { archived: !m.archived }) },
                      { l: "✏️ Rename (local)", fn: () => { const n = prompt("Nickname for this chat:", m.nickname ?? ""); if (n !== null) updateMeta(m.code, { nickname: n.slice(0, 40) || undefined }); } },
                      { l: "📖 Mark as unread", fn: () => updateMeta(m.code, { unread: 1 }) },
                      { l: "🚪 Leave", fn: () => leaveChat(m.code) },
                      { l: "🗑 Remove from list", fn: () => leaveChat(m.code, true) },
                    ].map((a, i) => (
                      <button key={i} onClick={() => { a.fn(); setShowChatMenu(null); }} className="block w-full rounded px-3 py-1.5 text-left text-[13px] hover:bg-black/5 dark:hover:bg-white/10">{a.l}</button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between border-t border-black/10 px-3 py-2 text-[11px] text-slate-500 dark:border-white/10">
          <span>{identity ? `👤 ${identity.displayName} • ${identity.anonId.slice(0, 10)}…` : "…"}</span>
          <span className="flex gap-2"><a href="/docs" className="underline">Docs</a><a href="/privacy" className="underline">Privacy</a><a href="/settings" className="underline">Full settings</a></span>
        </div>
      </aside>

      {/* ===== Chat pane ===== */}
      <main className={`relative flex min-w-0 flex-1 flex-col ${mobileChatOpen ? "flex" : "hidden md:flex"}`}>
        {!activeCode ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-[#f8f9fa] p-8 text-center dark:bg-[#222e35]">
            <div className="text-7xl">⚡</div>
            <h1 className="text-2xl font-bold">FlashChat Web</h1>
            <p className="max-w-md text-[14px] text-slate-500">Pick a chat on the left, or create / join a room with a short code like <code className="rounded bg-black/10 px-1">K7X2-92QP</code>. Share the link <code className="rounded bg-black/10 px-1">/c/K7X292QP</code> or QR — anyone with the code joins instantly.</p>
            <div className="flex gap-2">
              <button onClick={() => setShowNew(true)} className="rounded-full bg-[#00a884] px-5 py-2 font-semibold text-white">+ New chat</button>
              <button onClick={() => setShowJoin(true)} className="rounded-full border border-[#00a884] px-5 py-2 font-semibold">Join chat</button>
            </div>
            <div className="mt-4 grid max-w-lg grid-cols-2 gap-2 text-left text-[12px] text-slate-500 md:grid-cols-3">
              {["🔒 Optional E2EE", "📎 Files up to 25MB", "🎙 Voice notes", "😀 Reactions & replies", "📌 Pin & ⭐ star", "📞 Voice/video calls"].map((f) => (
                <div key={f} className="rounded-lg bg-white p-2 shadow-sm dark:bg-white/5">{f}</div>
              ))}
            </div>
            <div className="text-[12px] text-slate-400">Shortcuts: Ctrl/⌘+K search • Enter send • Shift+Enter newline • Esc close</div>
          </div>
        ) : (
          <>
            {/* header */}
            <header className="safe-top flex items-center gap-2 bg-[#f0f2f5] px-2 py-1.5 dark:bg-[#202c33]">
              <button className="rounded p-2 md:hidden" onClick={() => setMobileChatOpen(false)} aria-label="Back">←</button>
              <Avatar name={activeMeta?.nickname ?? activeInfo?.name ?? activeCode} color="#00a884" size={38} />
              <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setShowMembers(true)}>
                <div className="flex items-center gap-1 truncate text-[15px] font-semibold">
                  <span className="truncate">{activeMeta?.nickname ?? activeInfo?.name ?? prettyCodeClient(activeCode)}</span>
                  {activeInfo?.encrypted && <span title="End-to-end encrypted">🔒</span>}
                  {activeInfo?.noScreenshot && <span title="Sensitive: no-forward/screenshot mode">🛡</span>}
                </div>
                <div className="truncate text-[12px] text-slate-500 dark:text-slate-400">
                  {typing.length > 0 ? <span className="text-emerald-600">{typing.map((x) => x.name).join(", ")} typing…</span> : <span>{onlineCount} {t(settings.lang, "online")} • {activeInfo?.memberCount ?? members.length} members • <button className="underline" onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(prettyCodeClient(activeCode)); alert("Code copied: " + prettyCodeClient(activeCode)); }}>{prettyCodeClient(activeCode)} 📋</button></span>}
                </div>
              </div>
              <button onClick={() => setShowCalls(true)} className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10" title="Voice/video call" aria-label="Call">📞</button>
              <button onClick={() => setShowMedia(true)} className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10" title="Media, files, links" aria-label="Media">🖼️</button>
              <button onClick={() => { setShowMenu(!showMenu); }} className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Menu">⋮</button>
            </header>
            {showMenu && (
              <div className="absolute right-2 top-14 z-30 w-64 rounded-xl border border-black/10 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-[#233138]">
                {[
                  { l: "👥 Members & admins", fn: () => { setShowMembers(true); } },
                  { l: "🖼 Media, files, links", fn: () => setShowMedia(true) },
                  { l: showStarredOnly ? "☆ Show all" : "⭐ Starred only", fn: () => setShowStarredOnly(!showStarredOnly) },
                  { l: "📤 Export .txt", fn: () => exportChat("txt") },
                  { l: "📤 Export .json", fn: () => exportChat("json") },
                  { l: "🖨 Export .pdf (print)", fn: () => window.print() },
                  { l: "🧹 Clear chat (for me)", fn: async () => { if (confirm("Hide all messages locally? They stay for others.")) { setMessages([]); } } },
                  { l: "🚪 Leave chat", fn: () => leaveChat(activeCode) },
                  { l: "⚙️ Chat settings", fn: () => setShowMembers(true) },
                ].map((a, i) => (
                  <button key={i} onClick={() => { a.fn(); setShowMenu(false); }} className="block w-full rounded px-3 py-1.5 text-left text-[13px] hover:bg-black/5 dark:hover:bg-white/10">{a.l}</button>
                ))}
              </div>
            )}
            {(offline || reconnecting) && (
              <div className="bg-amber-500 px-3 py-1 text-center text-[12px] font-semibold text-white">{offline ? "📴 Offline — messages will queue and send on reconnect" : "🔄 Reconnecting…"}</div>
            )}
            {activeInfo?.disappearingTimer ? <div className="bg-black/5 px-3 py-0.5 text-center text-[11px] text-slate-500 dark:bg-white/5">⏳ Disappearing messages: {activeInfo.disappearingTimer === 3600 ? "1 hour" : activeInfo.disappearingTimer === 86400 ? "24 hours" : "7 days"}</div> : null}
            {pendingApproval && <div className="bg-blue-500 px-3 py-1 text-center text-[12px] text-white">⏳ Waiting for creator approval…</div>}

            {/* messages */}
            <div ref={scrollRef} onScroll={onScroll} onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={(e) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); }} className={`chat-scroll wallpaper-${activeInfo?.wallpaper ?? settings.wallpaper} relative flex-1 overflow-y-auto px-2 py-3 sm:px-8 ${activeInfo?.noScreenshot ? "no-screenshot" : ""}`}>
              {dragOver && <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-4 border-dashed border-[#00a884] bg-white/80 text-xl font-bold dark:bg-black/60">Drop files to send 📎</div>}
              {loadingMsgs ? (
                <div className="mx-auto max-w-2xl space-y-2">{[1, 2, 3, 4, 5].map((i) => <div key={i} className={`skeleton h-14 rounded-xl ${i % 2 ? "ml-10" : "mr-10"}`} />)}</div>
              ) : filteredMessages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <div className="text-6xl">👋</div>
                  <div className="font-bold">Say hello!</div>
                  <p className="max-w-xs text-[13px] text-slate-500">No messages yet. Invite with code <b>{prettyCodeClient(activeCode)}</b> or link <code>/c/{activeCode}</code>.</p>
                </div>
              ) : (
                <div className="mx-auto max-w-2xl space-y-1 pb-4">
                  {loadingMore && <div className="py-2 text-center text-[12px] text-slate-500">Loading older…</div>}
                  {grouped.map((g) => (
                    <div key={g.date}>
                      <div className="sticky top-0 z-10 mx-auto my-2 w-fit rounded-lg bg-white/90 px-3 py-1 text-[12px] shadow dark:bg-[#182229]">{g.date}</div>
                      {g.items.map((m) => {
                        const mine = m.senderAnonId === identity?.anonId;
                        const isSystem = m.kind === "system" || m.senderAnonId === "system";
                        if (isSystem) return <div key={m.id} className="mx-auto my-1 w-fit max-w-[90%] rounded-lg bg-[#fdf3c6] px-3 py-1 text-center text-[12px] text-slate-600 shadow dark:bg-[#182229] dark:text-slate-300">ℹ️ {m.content}</div>;
                        if (blocked.includes(m.senderAnonId)) return null;
                        const seenCount = m.seenBy?.length ?? 0;
                        return (
                          <div key={m.id} id={`msg-${m.id}`} className={`msg-in flex ${mine ? "justify-end" : "justify-start"}`}>
                            {!mine && <div className="mr-1 mt-1"><Avatar name={m.senderName} color={m.senderColor} size={28} /></div>}
                            <div className={`max-w-[82%] rounded-xl px-2.5 py-1.5 shadow-sm sm:max-w-[70%] ${mine ? "rounded-tr-none bg-[#d9fdd3] dark:bg-[#005c4b]" : "rounded-tl-none bg-white dark:bg-[#202c33]"}`}>
                              {!mine && <div className="text-[12px] font-semibold" style={{ color: m.senderColor }}>{m.senderName} <span className="ml-1 font-normal text-slate-400">{m.senderAnonId.slice(0, 6)}</span></div>}
                              {m.forwarded && <div className="text-[11px] italic text-slate-500">↪ Forwarded</div>}
                              {m.replyToId && (
                                <div className="mb-1 rounded border-l-4 border-[#00a884] bg-black/5 px-2 py-0.5 text-[12px] dark:bg-white/10">
                                  <div className="font-semibold text-[#008069] dark:text-emerald-300">{m.replyPreview?.senderName ?? "Reply"}</div>
                                  <div className="truncate">{m.replyPreview?.content ?? "…"}</div>
                                </div>
                              )}
                              {m.deletedForEveryone ? (
                                <div className="italic text-slate-500">🚫 This message was deleted</div>
                              ) : m.kind === "image" && m.fileUrl ? (
                                <div>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={m.fileUrl} alt={m.fileName ?? "image"} loading="lazy" onClick={() => setGalleryIdx(gallery.findIndex((g) => g.id === m.id))} className="max-h-72 cursor-zoom-in rounded-lg object-cover" />
                                  {m.content && m.content !== m.fileName && <div className="mt-1 text-[14px]" dangerouslySetInnerHTML={{ __html: renderMessageHtml({ ...m, kind: "text" }) }} />}
                                </div>
                              ) : m.kind === "video" && m.fileUrl ? (
                                <video src={m.fileUrl} controls className="max-h-72 rounded-lg" preload="metadata" />
                              ) : m.kind === "audio" && m.fileUrl ? (
                                <div className="min-w-[220px]">
                                  <audio src={m.fileUrl} controls className="w-full" style={{ height: 32 }} />
                                  {m.waveform && m.waveform !== "[]" && <WaveformBars data={m.waveform} />}
                                </div>
                              ) : m.kind === "file" || m.fileUrl ? (
                                <a href={m.fileUrl ?? "#"} download={m.fileName ?? true} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg bg-black/5 p-2 dark:bg-white/10">
                                  <span className="text-2xl">{fileIcon(m.fileName ?? "")}</span>
                                  <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{m.fileName}</span><span className="text-[11px] text-slate-500">{formatBytes(m.fileSize ?? 0)} • {m.fileMime}</span></span>
                                  <span>⬇️</span>
                                </a>
                              ) : (
                                <div className="rich text-[14.2px] leading-snug [&_.rich-link]:text-[#008069] [&_.rich-link]:underline dark:[&_.rich-link]:text-emerald-300 [&_.rich-code]:rounded [&_.rich-code]:bg-black/10 [&_.rich-code]:px-1 [&_.rich-code]:font-mono [&_.mention-me]:rounded [&_.mention-me]:bg-yellow-200 [&_.mention-me]:px-1 dark:[&_.mention-me]:bg-yellow-600" dangerouslySetInnerHTML={{ __html: renderMessageHtml(m) }} />
                              )}
                              {linkPreviews[m.id] && (
                                <a href={linkPreviews[m.id].url} target="_blank" rel="noreferrer" className="link-preview-card mt-1 flex gap-2 overflow-hidden rounded-lg border border-black/10 bg-black/[0.03] dark:border-white/10">
                                  {linkPreviews[m.id].image && <img src={linkPreviews[m.id].image} alt="" className="h-14 w-14 shrink-0 object-cover" />}
                                  <span className="min-w-0 p-1"><span className="block truncate text-[12px] font-semibold">{linkPreviews[m.id].title}</span><span className="block truncate text-[11px] text-slate-500">{linkPreviews[m.id].description}</span></span>
                                </a>
                              )}
                              {(m.reactions?.length ?? 0) > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {(m.reactions ?? []).map((r) => (
                                    <button key={r.emoji} onClick={() => toggleReaction(m.id, r.emoji)} className={`rounded-full border px-1.5 text-[12px] ${r.mine ? "border-[#00a884] bg-[#00a884]/10" : "border-black/10 bg-black/5 dark:border-white/10"}`}>{r.emoji} {r.count}</button>
                                  ))}
                                </div>
                              )}
                              <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-slate-500">
                                {m.editedAt && <span className="italic">edited</span>}
                                {starredIds.includes(m.id) && <span>⭐</span>}
                                <span>{formatClock(m.createdAt)}</span>
                                <Ticks mine={mine} seenCount={seenCount} totalMembers={members.length} />
                                <button onClick={() => setShowChatMenu(showChatMenu === m.id ? null : m.id)} className="rounded px-1 hover:bg-black/10" aria-label="Message options">▾</button>
                              </div>
                              {showChatMenu === m.id && (
                                <MessageMenu
                                  m={m} mine={mine} allowForward={activeInfo?.allowForward !== false}
                                  isStarred={starredIds.includes(m.id)}
                                  onClose={() => setShowChatMenu(null)}
                                  onReply={() => { setReplyTo(m); setShowChatMenu(null); inputRef.current?.focus(); }}
                                  onEdit={() => { setEditing(m); setInput(isEncryptedPayload(m.content) ? (decrypted[m.id] ?? "") : m.content); setShowChatMenu(null); }}
                                  onDelete={(mode: "me" | "everyone") => { setShowChatMenu(null); deleteMsg(m, mode); }}
                                  onReact={(e: string) => toggleReaction(m.id, e)}
                                  onStar={() => { setShowChatMenu(null); toggleStar(m.id); }}
                                  onCopy={() => { navigator.clipboard?.writeText(displayContent(m)); setShowChatMenu(null); }}
                                  onForward={() => { setForwardMsg(m); setShowChatMenu(null); }}
                                  onPin={async () => {
                                    setShowChatMenu(null);
                                    await fetch(`/api/chats/${activeCode}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: identity?.anonId, pinnedMessageId: m.id }) });
                                    alert("📌 Pinned to top");
                                  }}
                                  onSeen={async () => {
                                    setShowChatMenu(null);
                                    const r = await fetch(`/api/chats/${activeCode}/read?messageId=${m.id}`).then((x) => x.json()).catch(() => ({ seenBy: [] }));
                                    setSeenByFor({ id: m.id, list: r.seenBy ?? [] });
                                  }}
                                  onReport={() => { setReportTarget(m.senderAnonId); setShowChatMenu(null); }}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                  {newMessagesDivider && <div className="my-2 rounded bg-[#00a884] px-2 py-0.5 text-center text-[12px] font-semibold text-white">↓ New messages ↓</div>}
                </div>
              )}
              {showScrollBtn && (
                <button onClick={() => scrollToBottom(true)} className="absolute bottom-4 right-4 rounded-full bg-white p-2.5 shadow-lg dark:bg-[#202c33]" aria-label="Scroll to bottom">⬇️</button>
              )}
            </div>

            {/* reply / edit banner */}
            {replyTo && (
              <div className="flex items-center gap-2 bg-white px-3 py-1.5 text-[13px] dark:bg-[#111b21]">
                <div className="min-w-0 flex-1 truncate border-l-4 border-[#00a884] pl-2">Reply to <b>{replyTo.senderName}</b>: {(displayContent(replyTo) ?? "").slice(0, 80)}</div>
                <button onClick={() => setReplyTo(null)} aria-label="Cancel reply">✕</button>
              </div>
            )}
            {editing && (
              <div className="flex items-center gap-2 bg-yellow-100 px-3 py-1.5 text-[13px] dark:bg-yellow-900/30">
                <div className="flex-1">✏️ Editing… <button onClick={() => { setEditing(null); setInput(""); }} className="underline">cancel</button></div>
              </div>
            )}
            {/* uploads progress */}
            {Object.keys(uploadProgress).length > 0 && (
              <div className="space-y-1 bg-white p-2 dark:bg-[#111b21]">
                {Object.entries(uploadProgress).map(([id, pct]) => (
                  <div key={id} className="flex items-center gap-2 text-[12px]">
                    <div className="h-1.5 flex-1 overflow-hidden rounded bg-black/10"><div className="h-full bg-[#00a884]" style={{ width: `${pct}%` }} /></div>
                    <span>{pct}%</span>
                    <button onClick={() => xhrRefs.current[id]?.abort()} className="underline">Cancel</button>
                  </div>
                ))}
              </div>
            )}
            {/* mention autocomplete */}
            {mentionQuery !== null && (
              <div className="max-h-32 overflow-y-auto border-t border-black/10 bg-white text-[13px] dark:border-white/10 dark:bg-[#1f2c34]">
                {members.filter((x) => x.displayName.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 6).map((x) => (
                  <button key={x.anonId} onClick={() => { setInput((p) => p.replace(/@(\w*)$/, `@${x.displayName} `)); setMentionQuery(null); inputRef.current?.focus(); }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/10">
                    <Avatar name={x.displayName} color={x.avatarColor} size={22} /> {x.displayName}
                  </button>
                ))}
              </div>
            )}
            {/* input bar */}
            <div className="safe-bottom bg-[#f0f2f5] p-2 dark:bg-[#202c33]">
              <div className="flex items-end gap-1.5">
                <div className="flex gap-0.5">
                  <button onClick={() => setShowEmoji(!showEmoji)} className="rounded-full p-2 text-xl hover:bg-black/5 dark:hover:bg-white/10" aria-label="Emoji">😀</button>
                  <label className="cursor-pointer rounded-full p-2 text-xl hover:bg-black/5 dark:hover:bg-white/10" title="Attach (images, PDF, docs, audio, video) — or drag/drop, paste" aria-label="Attach">📎<input type="file" multiple className="hidden" onChange={(e) => { if (e.target.files) uploadFiles(e.target.files); e.target.value = ""; }} /></label>
                </div>
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value); emitTyping();
                    const m = e.target.value.match(/@(\w*)$/);
                    setMentionQuery(m ? m[1] : null);
                  }}
                  onPaste={(e) => {
                    const files: File[] = [];
                    for (const item of Array.from(e.clipboardData.items)) {
                      if (item.kind === "file") { const f = item.getAsFile(); if (f) files.push(f); }
                    }
                    if (files.length) { e.preventDefault(); uploadFiles(files); }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendText(); }
                    if (e.key === "ArrowUp" && !input) {
                      const mine = [...messages].reverse().find((x) => x.senderAnonId === identity?.anonId && x.kind === "text" && !x.deletedForEveryone);
                      if (mine) { setEditing(mine); setInput(displayContent(mine)); }
                    }
                  }}
                  rows={1}
                  placeholder={t(settings.lang, "typeMessage") + "  (Enter ↵ send • Shift+Enter newline)"}
                  className="max-h-32 min-h-[42px] flex-1 resize-none rounded-2xl bg-white px-4 py-2.5 text-[14.5px] outline-none dark:bg-[#2a3942] dark:placeholder:text-slate-400"
                  aria-label="Message input"
                />
                <VoiceButton onSend={(url, dur, wave) => sendText(url, { url, name: `voice-${Date.now()}.webm`, size: 0, mime: "audio/webm" }, "audio")} />
                <button onClick={() => sendText()} disabled={!input.trim()} className="rounded-full bg-[#00a884] p-2.5 text-white disabled:opacity-40" aria-label="Send">➤</button>
              </div>
              {showEmoji && (
                <div className="emoji-grid mt-2 grid max-h-44 grid-cols-10 gap-1 overflow-y-auto rounded-xl bg-white p-2 dark:bg-[#2a3942]">
                  {EMOJIS.map((e) => (
                    <button key={e} onClick={() => setInput((p) => p + e)} className="rounded p-1 text-xl hover:bg-black/5 dark:hover:bg-white/10" aria-label={`emoji ${e}`}>{e}</button>
                  ))}
                </div>
              )}
              <div className="mt-0.5 flex justify-between px-1 text-[10px] text-slate-400">
                <span>**bold** *italic* ~strike~ `code` • @mention • paste images • drag & drop</span>
                <span>{getQueue().length > 0 ? `📴 ${getQueue().length} queued` : ""}</span>
              </div>
            </div>
          </>
        )}
      </main>

      {/* ===== Modals ===== */}
      {showOnboard && (
        <Modal title="👋 Welcome to FlashChat" onClose={() => {}} wide={false}>
          <p className="text-[14px] text-slate-500">No login needed. Just pick a display name — we create an anonymous ID + private recovery key stored only in this browser.</p>
          <input value={onboardName} onChange={(e) => setOnboardName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doOnboard()} placeholder="Your display name (e.g. Alex)" maxLength={40} className="mt-3 w-full rounded-xl border border-black/10 bg-transparent px-3 py-2.5 outline-none focus:border-[#00a884] dark:border-white/10" aria-label="Display name" />
          <button onClick={doOnboard} className="mt-3 w-full rounded-xl bg-[#00a884] py-2.5 font-bold text-white">Start chatting →</button>
          <p className="mt-2 text-[11px] text-slate-400">Avatar colour auto-assigned • change anytime in Settings • recovery key shown after.</p>
        </Modal>
      )}
      {showNew && (
        <Modal title="＋ New chat room" onClose={() => setShowNew(false)} wide>
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-[13px]">Chat name<input value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} placeholder="e.g. Weekend trip 🌴" maxLength={80} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 outline-none dark:border-white/10" /></label>
            <label className="text-[13px]">Type<select value={newForm.type} onChange={(e) => setNewForm({ ...newForm, type: e.target.value as any })} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10"><option value="group">Group (up to N)</option><option value="dm">1-to-1 (locks to 2)</option></select></label>
            <label className="text-[13px]">Passcode (optional)<input value={newForm.passcode} onChange={(e) => setNewForm({ ...newForm, passcode: e.target.value })} placeholder="leave empty = open" maxLength={64} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 outline-none dark:border-white/10" /></label>
            <label className="text-[13px]">Max members<input type="number" min={2} max={500} value={newForm.maxMembers} onChange={(e) => setNewForm({ ...newForm, maxMembers: parseInt(e.target.value) || 50 })} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10" /></label>
            <label className="text-[13px]">Expiry<select value={newForm.expiry} onChange={(e) => setNewForm({ ...newForm, expiry: e.target.value })} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10"><option value="never">Never</option><option value="1h">1 hour</option><option value="1d">1 day</option><option value="7d">7 days</option></select></label>
            <label className="text-[13px]">Disappearing messages<select value={newForm.disappearing} onChange={(e) => setNewForm({ ...newForm, disappearing: parseInt(e.target.value) })} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10"><option value={0}>Off</option><option value={3600}>1 hour</option><option value={86400}>24 hours</option><option value={604800}>7 days</option></select></label>
            <label className="text-[13px]">Wallpaper<select value={newForm.wallpaper} onChange={(e) => setNewForm({ ...newForm, wallpaper: e.target.value })} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10">{WALLPAPERS.map((w) => <option key={w} value={w}>{w}</option>)}</select></label>
            <div className="flex flex-col gap-1 text-[13px]">
              <Toggle label="🔒 End-to-end encryption" v={newForm.encrypted} fn={(v) => setNewForm({ ...newForm, encrypted: v })} />
              <Toggle label="✅ Approve join requests" v={newForm.approval} fn={(v) => setNewForm({ ...newForm, approval: v })} />
              <Toggle label="↪ Allow forwarding" v={newForm.allowForward} fn={(v) => setNewForm({ ...newForm, allowForward: v })} />
              <Toggle label="🛡 Sensitive (no-forward hint)" v={newForm.noScreenshot} fn={(v) => setNewForm({ ...newForm, noScreenshot: v })} />
            </div>
          </div>
          <button onClick={createChat} className="mt-3 w-full rounded-xl bg-[#00a884] py-2.5 font-bold text-white">Generate code & create →</button>
          <p className="mt-1 text-[11px] text-slate-400">Long unguessable 8-char code • rate-limited • XSS-sanitized • executables blocked • auto-cleanup cron.</p>
        </Modal>
      )}
      {createdChat && (
        <Modal title="🎉 Chat created!" onClose={() => setCreatedChat(null)}>
          <div className="text-center">
            <div className="mx-auto w-fit rounded-2xl bg-black p-3"><QRCodeSVG value={`${location.origin}/c/${createdChat.code}`} size={160} /></div>
            <div className="mt-3 text-3xl font-black tracking-widest">{createdChat.pretty}</div>
            <div className="mt-1 flex justify-center gap-2">
              <button onClick={() => { navigator.clipboard?.writeText(createdChat.pretty); alert("Copied!"); }} className="rounded-full bg-black/5 px-3 py-1 text-[13px] dark:bg-white/10">📋 Copy</button>
              <button onClick={() => { navigator.clipboard?.writeText(`${location.origin}/c/${createdChat.code}`); alert("Link copied!"); }} className="rounded-full bg-black/5 px-3 py-1 text-[13px] dark:bg-white/10">🔗 Share link</button>
              <a href={`/c/${createdChat.code}`} className="rounded-full bg-[#00a884] px-3 py-1 text-[13px] text-white">Open →</a>
            </div>
          </div>
        </Modal>
      )}
      {showJoin && (
        <Modal title="🔑 Join chat" onClose={() => setShowJoin(false)}>
          <input value={joinCodeInput} onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())} placeholder="Enter code e.g. K7X2-92QP" className="w-full rounded-xl border border-black/10 bg-transparent px-3 py-2.5 text-center text-xl font-bold tracking-widest outline-none focus:border-[#00a884] dark:border-white/10" aria-label="Chat code" />
          <input value={joinPass} onChange={(e) => setJoinPass(e.target.value)} placeholder="Passcode if required" className="mt-2 w-full rounded-xl border border-black/10 bg-transparent px-3 py-2 outline-none dark:border-white/10" aria-label="Passcode" />
          <button onClick={() => joinChat()} className="mt-3 w-full rounded-xl bg-[#00a884] py-2.5 font-bold text-white">Join →</button>
          <div className="mt-2 text-center text-[12px] text-slate-500">or scan QR / open link <code>/c/CODE</code></div>
          <label className="mt-2 block cursor-pointer rounded-xl border border-dashed border-black/20 p-3 text-center text-[13px] dark:border-white/20">📷 Scan QR from image<input type="file" accept="image/*" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            try {
              if ("BarcodeDetector" in window) {
                const BD = (window as unknown as { BarcodeDetector: new (opts: unknown) => { detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
                const det = new BD({ formats: ["qr_code"] });
                const bmp = await createImageBitmap(f);
                const found = await det.detect(bmp);
                const txt: string = found?.[0]?.rawValue ?? "";
                const m = txt.match(/\/c\/([A-Za-z0-9-]+)/) ?? txt.match(/([A-Za-z0-9-]{4,})/);
                if (m) { setJoinCodeInput(m[1]); alert("QR decoded: " + m[1]); } else alert("No QR found");
              } else alert("QR scan not supported in this browser — type the code.");
            } catch { alert("QR decode failed"); }
          }} /></label>
        </Modal>
      )}
      {showSettings && identity && (
        <Modal title="⚙️ Settings" onClose={() => setShowSettings(false)} wide>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <div className="text-[13px] font-semibold">Profile</div>
              <input value={identity.displayName} onChange={(e) => setIdentity({ ...identity, displayName: e.target.value.slice(0, 40) })} onBlur={() => { saveIdentity(identity); presenceHeartbeat(); }} placeholder="Display name" className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10" />
              <input value={identity.statusLine} onChange={(e) => setIdentity({ ...identity, statusLine: e.target.value.slice(0, 120) })} onBlur={() => saveIdentity(identity)} placeholder="Status line" className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10" />
              <div className="mt-2 flex flex-wrap gap-1">{AVATAR_COLORS.map((c) => <button key={c} onClick={() => { const n = { ...identity, avatarColor: c }; setIdentity(n); saveIdentity(n); }} className={`h-7 w-7 rounded-full ${identity.avatarColor === c ? "ring-2 ring-offset-2 ring-[#00a884]" : ""}`} style={{ background: c }} aria-label={c} />)}</div>
              <div className="mt-2 rounded-lg bg-black/5 p-2 text-[12px] dark:bg-white/5">🔑 Recovery key (save it!):<div className="font-mono font-bold">{identity.recoveryKey}</div><div className="mt-1">Anon ID: <span className="font-mono">{identity.anonId}</span></div></div>
              <details className="mt-2 text-[12px]"><summary className="cursor-pointer underline">Recover on another device</summary><RecoverForm onDone={(id) => setIdentity(id)} /></details>
            </div>
            <div>
              <div className="text-[13px] font-semibold">Appearance & language</div>
              <div className="mt-1 flex gap-1">
                {(["light", "dark", "auto"] as const).map((m) => <button key={m} onClick={() => setSettings({ ...settings, theme: m })} className={`rounded-full px-3 py-1 text-[13px] ${settings.theme === m ? "bg-[#00a884] text-white" : "bg-black/5 dark:bg-white/10"}`}>{m}</button>)}
              </div>
              <select value={settings.lang} onChange={(e) => setSettings({ ...settings, lang: e.target.value as Lang })} className="mt-2 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10">
                <option value="en">English</option><option value="es">Español</option><option value="fr">Français</option><option value="de">Deutsch</option>
              </select>
              <div className="mt-2 flex flex-col gap-1 text-[13px]">
                <Toggle label="🔔 Notification sound" v={settings.notifSound} fn={(v) => setSettings({ ...settings, notifSound: v })} />
                <Toggle label="📲 Browser push notifications" v={settings.pushNotif} fn={async (v) => { if (v && "Notification" in window) { const p = await Notification.requestPermission(); if (p !== "granted") { alert("Push blocked"); return; } } setSettings({ ...settings, pushNotif: v }); }} />
                <Toggle label="🤬 Profanity filter" v={settings.profanity} fn={(v) => setSettings({ ...settings, profanity: v })} />
                <Toggle label="🟢 Show me online" v={settings.showOnline} fn={(v) => { setSettings({ ...settings, showOnline: v }); const id = { ...identity!, showOnline: v }; setIdentity(id); saveIdentity(id); }} />
              </div>
              <div className="mt-2 flex gap-2">
                <button onClick={() => exportChat("txt")} className="rounded-lg bg-black/5 px-3 py-1.5 text-[13px] dark:bg-white/10">Export .txt</button>
                <button onClick={() => exportChat("json")} className="rounded-lg bg-black/5 px-3 py-1.5 text-[13px] dark:bg-white/10">Export .json</button>
                <button onClick={() => { if (confirm("Clear ALL local data? (chats list, drafts, identity)")) { localStorage.clear(); sessionStorage.clear(); location.reload(); } }} className="rounded-lg bg-red-500/10 px-3 py-1.5 text-[13px] text-red-500">🗑 Clear local data</button>
              </div>
              <div className="mt-2 text-[11px] text-slate-400">Storage: ~{(JSON.stringify(localStorage).length / 1024).toFixed(1)} KB local • PWA installable • offline shell cached</div>
            </div>
          </div>
        </Modal>
      )}
      {showMembers && activeCode && (
        <Modal title={`👥 ${activeMeta?.nickname ?? activeInfo?.name ?? "Members"}`} onClose={() => setShowMembers(false)} wide>
          <MembersPanel code={activeCode} members={members} me={identity} info={activeInfo} onRefresh={() => { fetchMembers(); refreshChatsInfo(); }} chatPasscodes={chatPasscodes} setChatPasscodes={setChatPasscodes} />
        </Modal>
      )}
      {showMedia && (
        <Modal title="🖼 Media, files & links" onClose={() => setShowMedia(false)} wide>
          <div className="grid gap-3 md:grid-cols-3">
            <div><div className="font-semibold">📷 Media ({gallery.length})</div><div className="mt-1 grid max-h-64 grid-cols-3 gap-1 overflow-y-auto">{gallery.map((m, i) => <img key={m.id} src={m.fileUrl!} alt="" className="h-20 cursor-pointer rounded object-cover" onClick={() => setGalleryIdx(i)} />)}{gallery.length === 0 && <span className="text-[12px] text-slate-400">No media yet</span>}</div></div>
            <div><div className="font-semibold">📎 Files ({mediaFiles.length})</div><div className="mt-1 max-h-64 space-y-1 overflow-y-auto">{mediaFiles.map((m) => <a key={m.id} href={m.fileUrl!} download target="_blank" rel="noreferrer" className="block truncate rounded bg-black/5 px-2 py-1 text-[12px] dark:bg-white/5">{fileIcon(m.fileName ?? "")} {m.fileName} • {formatBytes(m.fileSize ?? 0)}</a>)}{mediaFiles.length === 0 && <span className="text-[12px] text-slate-400">No files</span>}</div></div>
            <div><div className="font-semibold">🔗 Links ({linkMsgs.length})</div><div className="mt-1 max-h-64 space-y-1 overflow-y-auto">{linkMsgs.map((m) => { const u = extractUrls(displayContent(m))[0]; return <a key={m.id} href={u} target="_blank" rel="noreferrer" className="block truncate rounded bg-black/5 px-2 py-1 text-[12px] underline dark:bg-white/5">{u}</a>; })}{linkMsgs.length === 0 && <span className="text-[12px] text-slate-400">No links</span>}</div></div>
          </div>
        </Modal>
      )}
      {forwardMsg && (
        <Modal title="↪ Forward to…" onClose={() => setForwardMsg(null)}>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {chatMetas.map((c) => (
              <button key={c.code} onClick={() => forwardTo(c.code)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-black/5 dark:hover:bg-white/10">
                <Avatar name={c.nickname ?? chatsInfo[c.code]?.name ?? c.pretty} color="#00a884" size={30} />
                <span className="truncate">{c.nickname ?? chatsInfo[c.code]?.name ?? c.pretty}</span>
                <span className="ml-auto text-[11px] text-slate-400">{c.pretty}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {galleryIdx !== null && gallery[galleryIdx] && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95" onClick={() => setGalleryIdx(null)}>
          <div className="flex items-center justify-between p-3 text-white">
            <span>{(galleryIdx ?? 0) + 1} / {gallery.length} • {gallery[galleryIdx].fileName}</span>
            <span className="flex gap-2">
              <a href={gallery[galleryIdx].fileUrl!} download onClick={(e) => e.stopPropagation()} className="rounded bg-white/20 px-3 py-1">⬇ Download</a>
              <button onClick={() => setGalleryIdx(null)} className="rounded bg-white/20 px-3 py-1">✕</button>
            </span>
          </div>
          <div className="flex flex-1 items-center justify-center gap-2 p-4" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setGalleryIdx((i) => (i! - 1 + gallery.length) % gallery.length)} className="rounded-full bg-white/20 p-3 text-white">‹</button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={gallery[galleryIdx].fileUrl!} alt="" className="max-h-[80vh] max-w-[85vw] rounded object-contain" />
            <button onClick={() => setGalleryIdx((i) => (i! + 1) % gallery.length)} className="rounded-full bg-white/20 p-3 text-white">›</button>
          </div>
        </div>
      )}
      {seenByFor && (
        <Modal title="👀 Seen by" onClose={() => setSeenByFor(null)}>
          {seenByFor.list.length === 0 ? <p className="text-[13px] text-slate-500">No reads yet.</p> : seenByFor.list.map((r: any, i: number) => <div key={i} className="rounded bg-black/5 px-2 py-1 text-[13px] dark:bg-white/5">{r.anonId} • {new Date(r.readAt).toLocaleString()}</div>)}
        </Modal>
      )}
      {reportTarget && (
        <Modal title="🚫 Report / block" onClose={() => setReportTarget(null)}>
          <p className="text-[13px]">Block <b className="font-mono">{reportTarget}</b> for you (hides their messages locally), or ask a group admin to ban them from the chat.</p>
          <div className="mt-3 flex gap-2">
            <button onClick={() => { setBlocked([...blocked, reportTarget]); setReportTarget(null); }} className="flex-1 rounded-xl bg-red-500 py-2 font-bold text-white">Block for me</button>
            <button onClick={async () => {
              try { await fetch(`/api/chats/${activeCode}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "ban", anonId: identity?.anonId, targetAnonId: reportTarget }) }); alert("Ban requested/executed (admin only)."); } catch {}
              setReportTarget(null);
            }} className="flex-1 rounded-xl bg-black/5 py-2 dark:bg-white/10">Request ban</button>
          </div>
        </Modal>
      )}
      {showCalls && activeCode && identity && (
        <CallModal code={activeCode} me={identity} members={members} onClose={() => { setShowCalls(false); setIncomingCall(null); }} incoming={incomingCall} />
      )}
      {incomingCall && !showCalls && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#111b21] px-4 py-3 text-white shadow-2xl">
          <span className="pulse-ring rounded-full bg-[#00a884] p-2">📞</span>
          <span>Incoming {incomingCall.kind} call from <b>{incomingCall.callerName}</b></span>
          <button onClick={() => setShowCalls(true)} className="rounded-full bg-[#00a884] px-4 py-1.5 font-bold">Answer</button>
          <button onClick={async () => { await fetch(`/api/chats/${activeCode}/calls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reject", callId: incomingCall.id, anonId: identity?.anonId }) }); setIncomingCall(null); }} className="rounded-full bg-red-500 px-4 py-1.5">Decline</button>
        </div>
      )}
      <div className="no-print" />
      <style>{`.rich{word-break:break-word}`}</style>
    </div>
  );
}

function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-2 sm:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div onClick={(e) => e.stopPropagation()} className={`max-h-[92dvh] w-full overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl dark:bg-[#1f2c34] ${wide ? "max-w-2xl" : "max-w-md"}`}>
        <div className="mb-2 flex items-center justify-between">
          <div className="font-bold">{title}</div>
          <button onClick={onClose} className="rounded-full px-2 py-1 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Toggle({ label, v, fn }: { label: string; v: boolean; fn: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-black/5 px-2 py-1.5 dark:bg-white/5">
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={v} onClick={() => fn(!v)} className={`h-5 w-10 rounded-full p-0.5 transition ${v ? "bg-[#00a884]" : "bg-slate-400"}`}>
        <span className={`block h-4 w-4 rounded-full bg-white transition ${v ? "translate-x-5" : ""}`} />
      </button>
    </label>
  );
}
function RecoverForm({ onDone }: { onDone: (id: Identity) => void }) {
  const [key, setKey] = useState("");
  const [anon, setAnon] = useState("");
  const [name, setName] = useState("");
  return (
    <div className="mt-1 rounded-lg bg-black/5 p-2 dark:bg-white/5">
      <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="Recovery key (RCV-…)" className="w-full rounded bg-transparent px-2 py-1 outline-none" />
      <input value={anon} onChange={(e) => setAnon(e.target.value)} placeholder="Old anon ID (optional)" className="mt-1 w-full rounded bg-transparent px-2 py-1 outline-none" />
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" className="mt-1 w-full rounded bg-transparent px-2 py-1 outline-none" />
      <button onClick={() => { if (!key.trim()) { alert("Enter key"); return; } import("@/lib/client-utils").then(({ recoverIdentity }) => onDone(recoverIdentity(key, anon, name))); }} className="mt-1 w-full rounded bg-[#00a884] py-1 text-white">Recover →</button>
    </div>
  );
}
function WaveformBars({ data }: { data: string }) {
  let arr: number[] = [];
  try { arr = JSON.parse(data); } catch {}
  if (!arr.length) return null;
  return (
    <div className="mt-1 flex h-6 items-end gap-[2px]">{arr.slice(0, 40).map((v, i) => <span key={i} className="w-1 rounded bg-[#00a884]" style={{ height: `${Math.max(3, Math.min(24, v))}px` }} />)}</div>
  );
}
function VoiceButton({ onSend }: { onSend: (url: string, dur: number, wave: string) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const timer = useRef<any>(null);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : undefined });
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        const blob = new Blob(chunks, { type: "audio/webm" });
        const fd = new FormData(); fd.append("file", blob, `voice-${Date.now()}.webm`);
        try {
          const r = await fetch("/api/upload", { method: "POST", body: fd });
          const d = await r.json();
          if (r.ok) onSend(d.url, secs, JSON.stringify(levels.length ? levels : Array.from({ length: 24 }, () => 6 + Math.random() * 18)));
          else alert(d.error ?? "Voice upload failed");
        } catch { alert("Voice upload failed"); }
        stream.getTracks().forEach((t) => t.stop());
        setSecs(0); setLevels([]);
      };
      mr.start();
      setRec(mr);
      timer.current = setInterval(() => { setSecs((s) => s + 1); setLevels((p) => [...p.slice(-39), 5 + Math.random() * 19]); }, 200);
    } catch { alert("Mic permission needed for voice notes"); }
  };
  const stop = (send: boolean) => {
    clearInterval(timer.current);
    if (!rec) return;
    if (!send) { rec.onstop = () => { rec.stream.getTracks().forEach((t) => t.stop()); }; try { rec.stop(); } catch {} setRec(null); setSecs(0); setLevels([]); return; }
    try { rec.stop(); } catch {}
    setRec(null);
  };
  if (rec) return (
    <span className="flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-1 text-[12px] text-red-500">
      <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> {(secs / 5).toFixed(1)}s
      <button onClick={() => stop(false)} className="px-1" aria-label="Cancel">✕</button>
      <button onClick={() => stop(true)} className="rounded-full bg-red-500 px-2 py-0.5 text-white" aria-label="Send voice">✓</button>
    </span>
  );
  return <button onClick={start} className="rounded-full p-2 text-xl hover:bg-black/5 dark:hover:bg-white/10" title="Voice note (record, waveform)" aria-label="Record voice">🎙</button>;
}
function MessageMenu({ m, mine, allowForward, isStarred, onClose, onReply, onEdit, onDelete, onReact, onStar, onCopy, onForward, onPin, onSeen, onReport }: any) {
  return (
    <div className="absolute right-0 z-20 w-56 rounded-xl border border-black/10 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-[#233138]" onClick={(e) => e.stopPropagation()}>
      <div className="flex gap-1 p-1">{["❤️", "😂", "😮", "😢", "🙏", "👍"].map((e) => <button key={e} onClick={() => { onReact(e); onClose(); }} className="rounded p-1 text-lg hover:bg-black/5 dark:hover:bg-white/10">{e}</button>)}</div>
      {[
        { l: "↩ Reply", fn: onReply },
        { l: "📋 Copy", fn: onCopy },
        ...(allowForward ? [{ l: "↪ Forward", fn: onForward }] : []),
        { l: isStarred ? "☆ Unstar" : "⭐ Star", fn: onStar },
        { l: "📌 Pin to top", fn: onPin },
        { l: "👀 Seen by", fn: onSeen },
        ...(mine ? [{ l: "✏️ Edit", fn: onEdit }] : []),
        { l: "🗑 Delete for me", fn: () => onDelete("me") },
        { l: "⛔ Delete for everyone", fn: () => onDelete("everyone") },
        ...(mine ? [] : [{ l: "🚫 Report/block", fn: onReport }]),
      ].map((a, i) => <button key={i} onClick={a.fn} className="block w-full rounded px-3 py-1 text-left text-[13px] hover:bg-black/5 dark:hover:bg-white/10">{a.l}</button>)}
    </div>
  );
}
function MembersPanel({ code, members, me, info, onRefresh, chatPasscodes, setChatPasscodes }: { code: string; members: any[]; me: Identity | null; info: any; onRefresh: () => void; chatPasscodes: Record<string, string>; setChatPasscodes: (v: Record<string, string>) => void }) {
  const [tab, setTab] = useState<"members" | "settings" | "requests">("members");
  const [name, setName] = useState(info?.name ?? "");
  const [dis, setDis] = useState(info?.disappearingTimer ?? 0);
  const [wall, setWall] = useState(info?.wallpaper ?? "default");
  const [e2eePass, setE2eePass] = useState(chatPasscodes[code] ?? "");
  const iAmAdmin = members.find((x) => x.anonId === me?.anonId)?.role === "creator" || members.find((x) => x.anonId === me?.anonId)?.role === "admin";
  const iAmCreator = members.find((x) => x.anonId === me?.anonId)?.role === "creator";
  const [requests, setRequests] = useState<any[]>([]);
  useEffect(() => { fetch(`/api/chats/${code}/requests`).then((r) => r.json()).then((d) => setRequests(d.requests ?? [])).catch(() => {}); }, [code]);
  const act = async (action: string, targetAnonId?: string) => {
    await fetch(`/api/chats/${code}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, anonId: me?.anonId, targetAnonId }) });
    onRefresh();
  };
  const save = async () => {
    const res = await fetch(`/api/chats/${code}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me?.anonId, name, disappearingTimer: dis, wallpaper: wall }) });
    if (res.ok) { alert("Saved"); onRefresh(); }
    else alert("Admin only / failed");
  };
  return (
    <div>
      <div className="flex gap-1 text-[13px]">
        {(["members", "requests", "settings"] as const).map((x) => <button key={x} onClick={() => setTab(x)} className={`rounded-full px-3 py-1 ${tab === x ? "bg-[#00a884] text-white" : "bg-black/5 dark:bg-white/10"}`}>{x}</button>)}
        <span className="ml-auto text-[12px] text-slate-500">code <b>{code.slice(0, 4)}-{code.slice(4)}</b> • <button className="underline" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/c/${code}`); alert("Invite link copied"); }}>copy invite link</button></span>
      </div>
      {tab === "members" && (
        <div className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {members.map((x) => (
            <div key={x.anonId} className="flex items-center gap-2 rounded-lg bg-black/[0.03] px-2 py-1.5 dark:bg-white/5">
              <Avatar name={x.displayName} color={x.avatarColor} size={30} />
              <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{x.displayName} {x.anonId === me?.anonId ? "(you)" : ""} {x.online ? <span className="text-emerald-500">• online</span> : <span className="text-slate-400">• last seen {x.lastSeenAt ? timeAgo(x.lastSeenAt) : "—"}</span>}</div><div className="text-[11px] text-slate-500">{x.role} {x.statusLine ? `• ${x.statusLine}` : ""}</div></div>
              {iAmAdmin && x.anonId !== me?.anonId && (
                <span className="flex gap-1 text-[11px]">
                  {iAmCreator && x.role !== "admin" && <button onClick={() => act("promote", x.anonId)} className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">↑ admin</button>}
                  {iAmCreator && x.role === "admin" && <button onClick={() => act("demote", x.anonId)} className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">↓ member</button>}
                  <button onClick={() => act("remove", x.anonId)} className="rounded bg-red-500/10 px-1.5 py-0.5 text-red-500">remove</button>
                  <button onClick={() => act("ban", x.anonId)} className="rounded bg-red-500/10 px-1.5 py-0.5 text-red-500">ban</button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {tab === "requests" && (
        <div className="mt-2 space-y-1">
          {requests.length === 0 ? <p className="text-[13px] text-slate-500">No pending requests.</p> : requests.map((r) => (
            <div key={r.id} className="flex items-center gap-2 rounded bg-black/5 px-2 py-1.5 dark:bg-white/5">
              <Avatar name={r.displayName} color={r.avatarColor} size={28} /><span className="flex-1 text-[13px]">{r.displayName}</span>
              <button onClick={async () => { await act("approve", r.anonId); setRequests(requests.filter((x) => x.id !== r.id)); }} className="rounded bg-[#00a884] px-2 py-0.5 text-white">Approve</button>
              <button onClick={async () => { await act("reject", r.anonId); setRequests(requests.filter((x) => x.id !== r.id)); }} className="rounded bg-red-500/10 px-2 py-0.5 text-red-500">Reject</button>
            </div>
          ))}
        </div>
      )}
      {tab === "settings" && (
        <div className="mt-2 space-y-2 text-[13px]">
          <label>Chat name (admin)<input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-1.5 dark:border-white/10" /></label>
          <label>Disappearing<select value={dis} onChange={(e) => setDis(parseInt(e.target.value))} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-1.5 dark:border-white/10"><option value={0}>Off</option><option value={3600}>1 hour</option><option value={86400}>24 hours</option><option value={604800}>7 days</option></select></label>
          <label>Wallpaper<select value={wall} onChange={(e) => setWall(e.target.value)} className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-1.5 dark:border-white/10">{["default", "doodle", "ocean", "forest", "sunset", "midnight"].map((w) => <option key={w} value={w}>{w}</option>)}</select></label>
          <label>E2EE passcode for this device<input value={e2eePass} onChange={(e) => setE2eePass(e.target.value)} placeholder="code or passcode used as key" className="mt-1 w-full rounded-lg border border-black/10 bg-transparent px-3 py-1.5 dark:border-white/10" /></label>
          <button onClick={() => { const n = { ...chatPasscodes, [code]: e2eePass }; setChatPasscodes(n); sessionStorage.setItem("flashchat.passcodes.v1", JSON.stringify(n)); alert("Passcode saved for this device"); }} className="rounded-lg bg-black/5 px-3 py-1.5 dark:bg-white/10">💾 Save E2EE key</button>
          <button onClick={save} disabled={!iAmAdmin} className="w-full rounded-xl bg-[#00a884] py-2 font-bold text-white disabled:opacity-40">Save (admin)</button>
          {iAmCreator && (
            <div className="flex gap-2">
              <button onClick={async () => { const r = await fetch(`/api/chats/${code}?action=regenerate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me?.anonId }) }).then((x) => x.json()); if (r.newCode) alert("New code: " + r.newCode + " — update your sidebar (old code invalid). Old list entry must be re-joined."); }} className="flex-1 rounded-lg bg-amber-500/15 px-2 py-1.5 text-amber-600">🔄 Regenerate code</button>
              <button onClick={async () => { if (!confirm("Close chat for everyone?")) return; await fetch(`/api/chats/${code}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me?.anonId, mode: "close" }) }); onRefresh(); }} className="flex-1 rounded-lg bg-red-500/10 px-2 py-1.5 text-red-500">⛔ Close chat</button>
              <button onClick={async () => { if (!confirm("DELETE chat + all messages for EVERYONE?")) return; await fetch(`/api/chats/${code}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anonId: me?.anonId, mode: "destroy" }) }); location.reload(); }} className="flex-1 rounded-lg bg-red-600 px-2 py-1.5 text-white">🗑 Delete all</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function CallModal({ code, me, members, onClose, incoming }: { code: string; me: Identity; members: any[]; onClose: () => void; incoming: any | null }) {
  const [kind, setKind] = useState<"video" | "audio">((incoming?.kind as any) ?? "video");
  const [status, setStatus] = useState(incoming ? "incoming" : "idle");
  const [callId, setCallId] = useState<string | null>(incoming?.id ?? null);
  const [muted, setMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollRef = useRef<any>(null);

  const setupPC = (onTrack: (s: MediaStream) => void) => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    pc.ontrack = (e) => onTrack(e.streams[0]);
    pcRef.current = pc;
    return pc;
  };
  const startCall = async (k: "video" | "audio") => {
    try {
      setKind(k); setStatus("calling");
      const stream = await navigator.mediaDevices.getUserMedia({ video: k === "video", audio: true });
      streamRef.current = stream;
      if (localRef.current) { localRef.current.srcObject = stream; }
      const pc = setupPC((s) => { if (remoteRef.current) remoteRef.current.srcObject = s; });
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const res = await fetch(`/api/chats/${code}/calls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", anonId: me.anonId, callerName: me.displayName, kind: k, offer: JSON.stringify(offer) }) });
      const data = await res.json();
      setCallId(data.call.id);
      // poll for answer
      pollRef.current = setInterval(async () => {
        const r = await fetch(`/api/chats/${code}/calls`).then((x) => x.json()).catch(() => null);
        const c = r?.calls?.find((x: any) => x.id === data.call.id);
        if (c?.answer && pc.signalingState !== "stable") {
          try { await pc.setRemoteDescription(JSON.parse(c.answer)); setStatus("in-call"); } catch {}
        }
        if (c?.status === "rejected") { setStatus("rejected"); clearInterval(pollRef.current); }
        if (c?.status === "ended") { endCall(true); }
      }, 2000);
    } catch { alert("Camera/mic needed"); setStatus("idle"); }
  };
  const answerCall = async () => {
    if (!incoming) return;
    try {
      setStatus("in-call");
      const stream = await navigator.mediaDevices.getUserMedia({ video: kind === "video", audio: true });
      streamRef.current = stream;
      if (localRef.current) localRef.current.srcObject = stream;
      const pc = setupPC((s) => { if (remoteRef.current) remoteRef.current.srcObject = s; });
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = JSON.parse(incoming.offer || "{}");
      if (offer.sdp) await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await fetch(`/api/chats/${code}/calls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "answer", callId: incoming.id, anonId: me.anonId, answer: JSON.stringify(answer) }) });
      setCallId(incoming.id);
      pollRef.current = setInterval(async () => {
        const r = await fetch(`/api/chats/${code}/calls`).then((x) => x.json()).catch(() => null);
        const c = r?.calls?.find((x: any) => x.id === incoming.id);
        if (c?.status === "ended") endCall(true);
      }, 3000);
    } catch { alert("Camera/mic needed"); }
  };
  const endCall = async (silent = false) => {
    clearInterval(pollRef.current);
    try { if (callId && !silent) await fetch(`/api/chats/${code}/calls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "end", callId, anonId: me.anonId }) }); } catch {}
    streamRef.current?.getTracks().forEach((t) => t.stop());
    try { pcRef.current?.close(); } catch {}
    setStatus("ended");
    setTimeout(onClose, 1200);
  };
  const toggleMute = () => {
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted(!muted);
  };
  const shareScreen = async () => {
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = s.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((x) => x.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
      if (localRef.current) localRef.current.srcObject = s;
      setSharing(true);
      track.onended = () => setSharing(false);
    } catch {}
  };
  useEffect(() => () => { clearInterval(pollRef.current); streamRef.current?.getTracks().forEach((t) => t.stop()); try { pcRef.current?.close(); } catch {} }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-[#111b21] p-4 text-white">
        <div className="mb-2 flex items-center justify-between"><b>📞 {status === "incoming" ? "Incoming call" : status === "idle" ? "Start call (WebRTC P2P)" : status} • {kind}</b><button onClick={onClose}>✕</button></div>
        {status === "idle" && (
          <div className="flex gap-2">
            <button onClick={() => startCall("video")} className="flex-1 rounded-xl bg-[#00a884] py-2 font-bold">🎥 Video call</button>
            <button onClick={() => startCall("audio")} className="flex-1 rounded-xl bg-white/10 py-2">🎙 Voice call</button>
          </div>
        )}
        {status === "incoming" && (
          <div className="flex gap-2">
            <button onClick={answerCall} className="flex-1 rounded-xl bg-[#00a884] py-2 font-bold">✅ Answer</button>
            <button onClick={async () => { await fetch(`/api/chats/${code}/calls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reject", callId: incoming.id, anonId: me.anonId }) }); onClose(); }} className="flex-1 rounded-xl bg-red-500 py-2">Decline</button>
          </div>
        )}
        {(status === "calling" || status === "in-call") && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <video ref={localRef} autoPlay muted playsInline className="h-44 rounded-xl bg-black object-cover" />
              <video ref={remoteRef} autoPlay playsInline className="h-44 rounded-xl bg-black object-cover" />
            </div>
            <div className="mt-2 flex gap-2 text-[13px]">
              <button onClick={toggleMute} className="flex-1 rounded-lg bg-white/10 py-1.5">{muted ? "🔇 Unmute" : "🎙 Mute"}</button>
              <button onClick={shareScreen} className="flex-1 rounded-lg bg-white/10 py-1.5">🖥 {sharing ? "Sharing…" : "Share screen"}</button>
              <button onClick={() => endCall()} className="flex-1 rounded-lg bg-red-500 py-1.5 font-bold">End ⏹</button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">P2P via STUN • signaling through chat channel • screen-share replaces video track.</p>
          </>
        )}
        {status === "ended" && <p className="py-4 text-center">Call ended 👋</p>}
        {status === "rejected" && <p className="py-4 text-center">Declined / no answer.</p>}
        <p className="mt-2 text-[11px] text-slate-400">Tip: both peers must have the chat open. Best in 1-to-1 rooms.</p>
      </div>
    </div>
  );
}
