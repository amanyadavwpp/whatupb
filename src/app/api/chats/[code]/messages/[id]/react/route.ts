import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, messages, reactions } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { normalizeCode, sanitizeText, publish } from "@/lib/server-utils";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string; id: string }> }) {
  try {
    const { code, id } = await ctx.params;
    const chatRows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
    const chat = chatRows[0];
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const emoji = sanitizeText(body.emoji ?? "", 16);
    if (!anonId || !emoji) return NextResponse.json({ error: "Missing" }, { status: 400 });
    const existing = await db.select().from(reactions).where(and(eq(reactions.messageId, id), eq(reactions.anonId, anonId), eq(reactions.emoji, emoji))).limit(1);
    if (existing.length > 0) {
      await db.delete(reactions).where(eq(reactions.id, existing[0].id));
    } else {
      await db.insert(reactions).values({ messageId: id, chatId: chat.id, anonId, emoji }).onConflictDoNothing();
    }
    publish(chat.code, "reaction", { messageId: id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
