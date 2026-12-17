import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, messages } from "@/db/schema";
import { eq, ilike, inArray, desc } from "drizzle-orm";
import { normalizeCode } from "@/lib/server-utils";
export const dynamic = "force-dynamic";
// GET ?q=...&codes=A,B
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    const codes = (url.searchParams.get("codes") ?? "").split(",").map((c) => normalizeCode(c)).filter(Boolean).slice(0, 50);
    if (!q || codes.length === 0) return NextResponse.json({ results: [] });
    const chatRows = await db.select().from(chats).where(inArray(chats.code, codes));
    const idToCode = new Map(chatRows.map((c) => [c.id, c.code]));
    const ids = chatRows.map((c) => c.id);
    if (ids.length === 0) return NextResponse.json({ results: [] });
    const rows = await db.select().from(messages)
      .where(ilike(messages.content, `%${q.replace(/[%_]/g, "")}%`))
      .orderBy(desc(messages.createdAt)).limit(50);
    const filtered = rows.filter((r) => idToCode.has(r.chatId) && !r.deletedForEveryone).slice(0, 50).map((r) => ({
      id: r.id, chatCode: idToCode.get(r.chatId), chatName: chatRows.find((c) => c.id === r.chatId)?.name,
      senderName: r.senderName, content: r.content.slice(0, 200), kind: r.kind, fileName: r.fileName,
      createdAt: r.createdAt,
    }));
    return NextResponse.json({ results: filtered });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
