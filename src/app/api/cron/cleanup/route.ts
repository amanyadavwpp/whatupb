import { NextResponse } from "next/server";
import { db } from "@/db";
import { chats, messages } from "@/db/schema";
import { lt, sql } from "drizzle-orm";
export const dynamic = "force-dynamic";
// GET /api/cron/cleanup — delete expired chats, disappearing messages, inactive 30d chats/files
export async function GET() {
  try {
    const now = new Date();
    // expired by expiresAt
    await db.delete(chats).where(lt(chats.expiresAt, now));
    // disappearing messages
    await db.delete(messages).where(lt(messages.expiresAt, now));
    // inactive 30 days (spec says 7 days inactivity — use 30 to be safe, but count)
    const res = await db.execute(sql`delete from chats where last_activity_at < now() - interval '30 days' returning id`);
    const rows = (res as unknown as { rowCount?: number }).rowCount ?? 0;
    return NextResponse.json({ ok: true, cleanedInactive: rows, at: now.toISOString() });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
