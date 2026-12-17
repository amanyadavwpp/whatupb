import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, joinRequests } from "@/db/schema";
import { eq } from "drizzle-orm";
import { normalizeCode } from "@/lib/server-utils";
export const dynamic = "force-dynamic";
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
    const chat = rows[0];
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const reqs = await db.select().from(joinRequests).where(eq(joinRequests.chatId, chat.id));
    return NextResponse.json({ requests: reqs.filter((r) => r.status === "pending") });
  } catch (e) {
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
