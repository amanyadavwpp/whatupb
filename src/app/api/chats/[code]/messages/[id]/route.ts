import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers, messages } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { normalizeCode, sanitizeText, publish } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

async function getChat(code: string) {
  const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
  return rows[0] ?? null;
}

// PATCH edit
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ code: string; id: string }> }) {
  try {
    const { code, id } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const content = sanitizeText(body.content ?? "", 4000);
    if (!content.trim()) return NextResponse.json({ error: "Empty" }, { status: 400 });
    const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    const msg = rows[0];
    if (!msg || msg.chatId !== chat.id) return NextResponse.json({ error: "Message not found" }, { status: 404 });
    if (msg.senderAnonId !== anonId) return NextResponse.json({ error: "Only author can edit" }, { status: 403 });
    if (msg.deletedForEveryone) return NextResponse.json({ error: "Deleted" }, { status: 400 });
    // 15 min edit window? allow 24h
    if (Date.now() - new Date(msg.createdAt).getTime() > 24 * 3600_000) return NextResponse.json({ error: "Edit window expired" }, { status: 400 });
    await db.update(messages).set({ content, editedAt: new Date() }).where(eq(messages.id, id));
    publish(chat.code, "message-edited", { id, content });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

// DELETE: ?mode=me|everyone & anonId
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ code: string; id: string }> }) {
  try {
    const { code, id } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const url = new URL(req.url);
    const mode = url.searchParams.get("mode") ?? "me";
    const anonId = sanitizeText(url.searchParams.get("anonId") ?? "", 64);
    const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    const msg = rows[0];
    if (!msg || msg.chatId !== chat.id) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (mode === "everyone") {
      const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
      const me = members.find((m) => m.anonId === anonId);
      const isAuthor = msg.senderAnonId === anonId;
      const isAdmin = me && (me.role === "creator" || me.role === "admin");
      if (!isAuthor && !isAdmin) return NextResponse.json({ error: "No permission" }, { status: 403 });
      await db.update(messages).set({ deletedForEveryone: true, content: "", fileUrl: null }).where(eq(messages.id, id));
      publish(chat.code, "message-deleted", { id, mode: "everyone" });
      return NextResponse.json({ ok: true });
    } else {
      let arr: string[] = [];
      try { arr = JSON.parse(msg.deletedFor ?? "[]"); } catch {}
      if (!arr.includes(anonId)) arr.push(anonId);
      await db.update(messages).set({ deletedFor: JSON.stringify(arr) }).where(eq(messages.id, id));
      publish(chat.code, "message-deleted", { id, mode: "me", anonId });
      return NextResponse.json({ ok: true });
    }
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
