import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, calls } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { normalizeCode, sanitizeText, publish } from "@/lib/server-utils";
export const dynamic = "force-dynamic";

async function getChat(code: string) {
  const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
  return rows[0] ?? null;
}
// GET active calls
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const chat = await getChat(code);
  if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rows = await db.select().from(calls).where(eq(calls.chatId, chat.id)).orderBy(desc(calls.createdAt)).limit(5);
  return NextResponse.json({ calls: rows });
}
// POST { action: start|answer|end|reject, anonId, callerName, kind, offer, answer, callId }
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const action = body.action as string;
    const anonId = sanitizeText(body.anonId ?? "", 64);
    if (action === "start") {
      const callerName = sanitizeText(body.callerName ?? "Someone", 40);
      const kind = body.kind === "audio" ? "audio" : "video";
      const offer = typeof body.offer === "string" ? body.offer.slice(0, 20000) : "";
      const [row] = await db.insert(calls).values({ chatId: chat.id, callerAnonId: anonId, callerName, kind, status: "ringing", offer }).returning();
      publish(chat.code, "call", { event: "incoming", call: row });
      return NextResponse.json({ call: row });
    }
    const callId = body.callId as string;
    if (!callId) return NextResponse.json({ error: "callId required" }, { status: 400 });
    const existing = (await db.select().from(calls).where(eq(calls.id, callId)).limit(1))[0];
    if (!existing) return NextResponse.json({ error: "Call not found" }, { status: 404 });
    if (action === "answer") {
      const answer = typeof body.answer === "string" ? body.answer.slice(0, 20000) : "";
      await db.update(calls).set({ answer, status: "accepted", updatedAt: new Date() }).where(eq(calls.id, callId));
      publish(chat.code, "call", { event: "answered", callId, answer });
      return NextResponse.json({ ok: true });
    }
    if (action === "end" || action === "reject") {
      await db.update(calls).set({ status: action === "end" ? "ended" : "rejected", updatedAt: new Date() }).where(eq(calls.id, callId));
      publish(chat.code, "call", { event: action === "end" ? "ended" : "rejected", callId });
      return NextResponse.json({ ok: true });
    }
    if (action === "offer-update") {
      const offer = typeof body.offer === "string" ? body.offer.slice(0, 20000) : "";
      await db.update(calls).set({ offer, updatedAt: new Date() }).where(eq(calls.id, callId));
      publish(chat.code, "call", { event: "offer", callId, offer });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown" }, { status: 400 });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
