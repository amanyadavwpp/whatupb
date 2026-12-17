import { NextResponse } from "next/server";
import { db } from "@/db";
import { chats, messages, chatMembers } from "@/db/schema";
import { count, sum, sql } from "drizzle-orm";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const [c] = await db.select({ n: count() }).from(chats);
    const [m] = await db.select({ n: count() }).from(messages);
    const [u] = await db.select({ n: count() }).from(chatMembers);
    const [s] = await db.select({ total: sum(messages.fileSize) }).from(messages);
    const active = await db.execute(sql`select count(*)::int as n from chats where last_activity_at > now() - interval '1 day'`);
    const activeDay = ((active as unknown as { rows?: { n?: number }[] }).rows?.[0]?.n) ?? 0;
    return NextResponse.json({
      activeChats: c.n, totalMessages: m.n, totalMembers: u.n,
      storageBytes: Number(s.total ?? 0), activeLast24h: activeDay,
      note: "No message content is exposed in admin stats (privacy-preserving).",
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
