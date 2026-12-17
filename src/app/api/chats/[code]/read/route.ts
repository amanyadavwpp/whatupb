import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, messages, reads } from "@/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { normalizeCode, sanitizeText, publish } from "@/lib/server-utils";
export const dynamic = "force-dynamic";

// POST { anonId, messageIds: string[] } — mark read
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
    const chat = rows[0];
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const ids: string[] = Array.isArray(body.messageIds) ? body.messageIds.slice(0, 100) : [];
    if (!anonId) return NextResponse.json({ error: "Missing" }, { status: 400 });
    for (const mid of ids) {
      try {
        await db.insert(reads).values({ messageId: mid, chatId: chat.id, anonId }).onConflictDoNothing();
      } catch {}
    }
    if (ids.length) publish(chat.code, "read", { anonId, messageIds: ids });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
// GET ?messageId= — seen-by list
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const messageId = new URL(req.url).searchParams.get("messageId") ?? "";
    const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
    const chat = rows[0];
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!messageId) return NextResponse.json({ seenBy: [] });
    const rd = await db.select().from(reads).where(eq(reads.messageId, messageId));
    return NextResponse.json({ seenBy: rd });
  } catch (e) {
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
