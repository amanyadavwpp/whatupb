import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, stars } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { normalizeCode, sanitizeText } from "@/lib/server-utils";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string; id: string }> }) {
  try {
    const { code, id } = await ctx.params;
    const chatRows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
    const chat = chatRows[0];
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    if (!anonId) return NextResponse.json({ error: "Missing" }, { status: 400 });
    const existing = await db.select().from(stars).where(and(eq(stars.messageId, id), eq(stars.anonId, anonId))).limit(1);
    if (existing.length > 0) {
      await db.delete(stars).where(eq(stars.id, existing[0].id));
      return NextResponse.json({ ok: true, starred: false });
    }
    await db.insert(stars).values({ messageId: id, chatId: chat.id, anonId }).onConflictDoNothing();
    return NextResponse.json({ ok: true, starred: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const anonId = new URL(req.url).searchParams.get("anonId") ?? "";
    const chatRows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
    const chat = chatRows[0];
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const rows = await db.select().from(stars).where(and(eq(stars.chatId, chat.id), eq(stars.anonId, anonId)));
    return NextResponse.json({ starredIds: rows.map((r) => r.messageId) });
  } catch (e) {
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
