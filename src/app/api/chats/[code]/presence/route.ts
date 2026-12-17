import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers } from "@/db/schema";
import { eq } from "drizzle-orm";
import { normalizeCode, sanitizeText, setPresence, getPresence, publish } from "@/lib/server-utils";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const name = sanitizeText(body.name ?? "Someone", 40);
    const color = sanitizeText(body.color ?? "#25D366", 16);
    if (!anonId) return NextResponse.json({ error: "Missing" }, { status: 400 });
    setPresence(code, anonId, name, color);
    // update heartbeat best-effort
    try {
      const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
      const chat = rows[0];
      if (chat) {
        const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
        const me = members.find((m) => m.anonId === anonId);
        if (me) await db.update(chatMembers).set({ heartbeatAt: new Date(), lastSeenAt: new Date() }).where(eq(chatMembers.id, me.id));
      }
    } catch {}
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "Failed" }, { status: 500 }); }
}
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const presence = getPresence(code);
  return NextResponse.json({ online: presence, count: presence.length });
}
