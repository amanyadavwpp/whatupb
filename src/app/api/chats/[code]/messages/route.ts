import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers, messages, reactions, reads, blocks } from "@/db/schema";
import { eq, and, desc, lt, sql, asc } from "drizzle-orm";
import { normalizeCode, sanitizeText, rateLimit, getClientIp, publish } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

async function getChat(code: string) {
  const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
  return rows[0] ?? null;
}

// GET paginated: ?before=ISO&limit=30, ?after=ISO, ?around? we support before/after
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const url = new URL(req.url);
    const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "40", 10) || 40, 1), 100);
    const before = url.searchParams.get("before");
    const after = url.searchParams.get("after");
    const anonId = url.searchParams.get("anonId") ?? "";

    // cleanup expired disappearing on read (best-effort)
    // fetch
    let rows;
    if (before) {
      rows = await db.select().from(messages)
        .where(and(eq(messages.chatId, chat.id), lt(messages.createdAt, new Date(before))))
        .orderBy(desc(messages.createdAt)).limit(limit);
    } else if (after) {
      rows = await db.select().from(messages)
        .where(and(eq(messages.chatId, chat.id), sql`${messages.createdAt} > ${new Date(after)}`))
        .orderBy(asc(messages.createdAt)).limit(limit);
    } else {
      rows = await db.select().from(messages)
        .where(eq(messages.chatId, chat.id))
        .orderBy(desc(messages.createdAt)).limit(limit);
      rows = rows.reverse();
    }
    if (before) rows = rows.reverse();

    // filter deleted-for-me and expired
    const now = Date.now();
    const filtered = rows.filter((m) => {
      if (m.expiresAt && new Date(m.expiresAt).getTime() < now) return false;
      if (anonId) {
        try {
          const arr = JSON.parse(m.deletedFor ?? "[]");
          if (Array.isArray(arr) && arr.includes(anonId)) return false;
        } catch {}
      }
      return true;
    });

    // enrich with reactions + reads + reply preview
    const ids = filtered.map((m) => m.id);
    let reactionMap: Record<string, { emoji: string; count: number; mine: boolean }[]> = {};
    let readMap: Record<string, { anonId: string; readAt: string }[]> = {};
    if (ids.length > 0) {
      const { inArray } = await import("drizzle-orm");
      const reacs = await db.select().from(reactions).where(inArray(reactions.messageId, ids));
      const grouped: Record<string, Record<string, { count: number; mine: boolean }>> = {};
      for (const r of reacs) {
        if (!grouped[r.messageId]) grouped[r.messageId] = {};
        if (!grouped[r.messageId][r.emoji]) grouped[r.messageId][r.emoji] = { count: 0, mine: false };
        grouped[r.messageId][r.emoji].count++;
        if (r.anonId === anonId) grouped[r.messageId][r.emoji].mine = true;
      }
      for (const mid of Object.keys(grouped)) {
        reactionMap[mid] = Object.entries(grouped[mid]).map(([emoji, v]) => ({ emoji, ...v }));
      }
      const rd = await db.select().from(reads).where(inArray(reads.messageId, ids));
      for (const r of rd) {
        if (!readMap[r.messageId]) readMap[r.messageId] = [];
        readMap[r.messageId].push({ anonId: r.anonId, readAt: r.readAt?.toISOString() ?? "" });
      }
    }
    // reply previews
    const replyIds = filtered.map((m) => m.replyToId).filter(Boolean) as string[];
    let replyMap: Record<string, { senderName: string; content: string; kind: string }> = {};
    if (replyIds.length > 0) {
      const { inArray } = await import("drizzle-orm");
      const rmsgs = await db.select().from(messages).where(inArray(messages.id, replyIds));
      for (const rm of rmsgs) replyMap[rm.id] = { senderName: rm.senderName, content: rm.deletedForEveryone ? "Deleted message" : (rm.content ?? "").slice(0, 200), kind: rm.kind };
    }

    return NextResponse.json({ messages: filtered.map((m) => ({ ...m, reactions: reactionMap[m.id] ?? [], seenBy: readMap[m.id] ?? [], replyPreview: m.replyToId ? replyMap[m.replyToId] ?? null : null })), hasMore: rows.length >= limit });
  } catch (e) {
    console.error("get messages", e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

// POST send
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (chat.closed) return NextResponse.json({ error: "Chat closed" }, { status: 410 });
    if (chat.expiresAt && new Date(chat.expiresAt).getTime() < Date.now()) return NextResponse.json({ error: "Chat expired" }, { status: 410 });

    const ip = getClientIp(req);
    const rl = rateLimit(`msg:${ip}`, 30, 60_000);
    if (!rl.ok) return NextResponse.json({ error: "Slow down — flood protection." }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    if (!anonId) return NextResponse.json({ error: "anonId required" }, { status: 400 });
    const memberRows = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
    const me = memberRows.find((m) => m.anonId === anonId);
    if (!me) return NextResponse.json({ error: "Join the chat first" }, { status: 403 });
    if (me.banned) return NextResponse.json({ error: "Banned" }, { status: 403 });
    if (me.role === "pending") return NextResponse.json({ error: "Waiting for approval" }, { status: 403 });

    const kind = ["text", "image", "file", "audio", "video", "system"].includes(body.kind) ? body.kind : "text";
    let content = sanitizeText(body.content ?? "", 4000);
    if (kind === "text" && !content.trim()) return NextResponse.json({ error: "Empty message" }, { status: 400 });
    const replyToId = typeof body.replyToId === "string" && body.replyToId ? body.replyToId : null;
    const forwarded = !!body.forwarded;
    if (forwarded && !chat.allowForward) return NextResponse.json({ error: "Forwarding disabled in this chat" }, { status: 403 });

    // block check: if sender blocked by many? we just allow but filter client-side. Enforce: if content mentions blocked? skip.
    const fileUrl = typeof body.fileUrl === "string" ? body.fileUrl.slice(0, 1000) : null;
    const fileName = typeof body.fileName === "string" ? sanitizeText(body.fileName, 200) : null;
    const fileSize = typeof body.fileSize === "number" ? Math.min(body.fileSize, 50 * 1024 * 1024) : 0;
    const fileMime = typeof body.fileMime === "string" ? body.fileMime.slice(0, 120) : null;
    const thumbUrl = typeof body.thumbUrl === "string" ? body.thumbUrl.slice(0, 1000) : null;
    const durationSec = typeof body.durationSec === "number" ? Math.min(body.durationSec, 3600) : 0;
    const waveform = typeof body.waveform === "string" ? body.waveform.slice(0, 4000) : "[]";

    let expiresAt: Date | null = null;
    if (chat.disappearingTimer > 0) expiresAt = new Date(Date.now() + chat.disappearingTimer * 1000);

    const [msg] = await db.insert(messages).values({
      chatId: chat.id,
      senderAnonId: anonId,
      senderName: me.displayName,
      senderColor: me.avatarColor,
      kind,
      content: content || (fileName ?? ""),
      replyToId,
      forwarded,
      fileUrl, fileName, fileSize, fileMime, thumbUrl, durationSec, waveform,
      expiresAt,
    }).returning();

    await db.update(chats).set({ lastActivityAt: new Date() }).where(eq(chats.id, chat.id));
    // auto-mark sender read
    await db.insert(reads).values({ messageId: msg.id, chatId: chat.id, anonId }).onConflictDoNothing();

    publish(chat.code, "message", { message: msg });
    return NextResponse.json({ message: msg });
  } catch (e) {
    console.error("send", e);
    return NextResponse.json({ error: "Send failed" }, { status: 500 });
  }
}
