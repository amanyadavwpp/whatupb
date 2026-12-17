import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers, messages } from "@/db/schema";
import { eq, desc, count } from "drizzle-orm";
import { normalizeCode, sanitizeText, publish, hashPasscode, genCode } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

async function findChat(code: string) {
  const norm = normalizeCode(code);
  const rows = await db.select().from(chats).where(eq(chats.code, norm)).limit(1);
  return rows[0] ?? null;
}

// GET info (passcode not required to see metadata except name hidden? we return hasPasscode)
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await findChat(code);
    if (!chat) return NextResponse.json({ error: "Chat not found" }, { status: 404 });
    if (chat.expiresAt && new Date(chat.expiresAt).getTime() < Date.now()) {
      return NextResponse.json({ error: "Chat expired", expired: true }, { status: 410 });
    }
    if (chat.closed) return NextResponse.json({ error: "Chat closed by admin", closed: true }, { status: 410 });
    const memberCount = await db.select({ n: count() }).from(chatMembers).where(eq(chatMembers.chatId, chat.id));
    const pinned = chat.pinnedMessageId
      ? (await db.select().from(messages).where(eq(messages.id, chat.pinnedMessageId)).limit(1))[0] ?? null
      : null;
    const { passcodeHash: _ph, ...safe } = chat as Record<string, unknown>;
    return NextResponse.json({ chat: { ...safe, hasPasscode: !!chat.passcodeHash, memberCount: memberCount[0]?.n ?? 0 }, pinned });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

// PATCH update (creator/admin): name, disappearingTimer, wallpaper, allowForward, noScreenshot, maxMembers, encrypted, approvalRequired, pinnedMessageId
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await findChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    if (!anonId) return NextResponse.json({ error: "anonId required" }, { status: 400 });
    const me = (await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id))).find((m) => m.anonId === anonId);
    if (!me || (me.role !== "creator" && me.role !== "admin")) return NextResponse.json({ error: "Admin only" }, { status: 403 });

    const patch: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) patch.name = sanitizeText(body.name, 80);
    if (typeof body.disappearingTimer === "number" && [0, 3600, 86400, 604800].includes(body.disappearingTimer)) patch.disappearingTimer = body.disappearingTimer;
    if (typeof body.wallpaper === "string") patch.wallpaper = sanitizeText(body.wallpaper, 30);
    if (typeof body.allowForward === "boolean") patch.allowForward = body.allowForward;
    if (typeof body.noScreenshot === "boolean") patch.noScreenshot = body.noScreenshot;
    if (typeof body.approvalRequired === "boolean") patch.approvalRequired = body.approvalRequired;
    if (typeof body.encrypted === "boolean") patch.encrypted = body.encrypted;
    if (typeof body.maxMembers === "number") patch.maxMembers = Math.min(Math.max(body.maxMembers, 2), 500);
    if (body.pinnedMessageId === null || typeof body.pinnedMessageId === "string") patch.pinnedMessageId = body.pinnedMessageId || null;
    if (typeof body.close === "boolean") patch.closed = body.close;
    if (typeof body.newPasscode === "string") {
      patch.passcodeHash = body.newPasscode ? hashPasscode(body.newPasscode.slice(0, 64)) : null;
    }
    if (Object.keys(patch).length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    await db.update(chats).set({ ...patch, lastActivityAt: new Date() } as typeof chats.$inferInsert).where(eq(chats.id, chat.id));
    publish(chat.code, "chat-updated", patch);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

// DELETE — close/delete for everyone (creator only) or clear handled client-side
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await findChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? new URL(req.url).searchParams.get("anonId") ?? "", 64);
    const mode = body.mode ?? new URL(req.url).searchParams.get("mode") ?? "close";
    const meRows = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
    const me = meRows.find((m) => m.anonId === anonId);
    if (!me || me.role !== "creator") return NextResponse.json({ error: "Creator only" }, { status: 403 });
    if (mode === "destroy") {
      await db.delete(chats).where(eq(chats.id, chat.id));
      publish(chat.code, "chat-deleted", {});
      return NextResponse.json({ ok: true, destroyed: true });
    }
    await db.update(chats).set({ closed: true }).where(eq(chats.id, chat.id));
    await db.insert(messages).values({
      chatId: chat.id, senderAnonId: "system", senderName: "System", senderColor: "#8696a0", kind: "system", content: "Chat was closed by the creator",
    });
    publish(chat.code, "chat-closed", {});
    return NextResponse.json({ ok: true, closed: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

// POST regenerate code — creator only, invalidates old
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const action = new URL(req.url).searchParams.get("action");
    if (action !== "regenerate") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    const chat = await findChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const me = (await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id))).find((m) => m.anonId === anonId);
    if (!me || me.role !== "creator") return NextResponse.json({ error: "Creator only" }, { status: 403 });
    let newCode = "";
    for (let i = 0; i < 8; i++) {
      const c = normalizeCode(genCode(8));
      const ex = await db.select({ id: chats.id }).from(chats).where(eq(chats.code, c)).limit(1);
      if (ex.length === 0) { newCode = c; break; }
    }
    await db.update(chats).set({ code: newCode }).where(eq(chats.id, chat.id));
    await db.insert(messages).values({
      chatId: chat.id, senderAnonId: "system", senderName: "System", senderColor: "#8696a0", kind: "system", content: "Chat code was regenerated. Old links no longer work.",
    });
    publish(chat.code, "chat-regenerated", { newCode });
    publish(newCode, "chat-regenerated", { newCode });
    return NextResponse.json({ ok: true, newCode });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
