import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers, messages } from "@/db/schema";
import { eq, inArray, desc } from "drizzle-orm";
import { genCode, normalizeCode, hashPasscode, sanitizeText, rateLimit, getClientIp, publish } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

function expiryToDate(v: string | null | undefined): Date | null {
  if (!v || v === "never") return null;
  if (v === "1h") return new Date(Date.now() + 3600_000);
  if (v === "1d") return new Date(Date.now() + 86400_000);
  if (v === "7d") return new Date(Date.now() + 7 * 86400_000);
  return null;
}

// POST /api/chats — create new chat
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rl = rateLimit(`create:${ip}`, 10, 60_000);
    if (!rl.ok) return NextResponse.json({ error: "Rate limited. Try again shortly." }, { status: 429 });
    const body = await req.json().catch(() => ({}));
    const name = sanitizeText(body.name ?? "Untitled chat", 80) || "Untitled chat";
    const type = body.type === "dm" ? "dm" : "group";
    const passcode = typeof body.passcode === "string" ? body.passcode.slice(0, 64) : "";
    const maxMembers = Math.min(Math.max(parseInt(body.maxMembers ?? "50", 10) || 50, 2), 500);
    const disappearingTimer = [0, 3600, 86400, 604800].includes(body.disappearingTimer) ? body.disappearingTimer : 0;
    const encrypted = !!body.encrypted;
    const approvalRequired = !!body.approvalRequired;
    const allowForward = body.allowForward !== false;
    const noScreenshot = !!body.noScreenshot;
    const wallpaper = sanitizeText(body.wallpaper ?? "default", 30) || "default";
    const creatorAnonId = sanitizeText(body.creatorAnonId ?? "", 64);
    const creatorName = sanitizeText(body.creatorName ?? "Creator", 40) || "Creator";
    const creatorColor = sanitizeText(body.creatorColor ?? "#25D366", 16) || "#25D366";

    // unique code
    let code = "";
    for (let i = 0; i < 8; i++) {
      const c = normalizeCode(genCode(8));
      const existing = await db.select({ id: chats.id }).from(chats).where(eq(chats.code, c)).limit(1);
      if (existing.length === 0) { code = c; break; }
    }
    if (!code) return NextResponse.json({ error: "Could not generate code, retry." }, { status: 500 });

    const expiresAt = expiryToDate(body.expiry);
    const [row] = await db.insert(chats).values({
      code,
      name,
      type,
      passcodeHash: passcode ? hashPasscode(passcode) : null,
      maxMembers: type === "dm" ? 2 : maxMembers,
      expiresAt,
      disappearingTimer,
      encrypted,
      approvalRequired,
      allowForward,
      noScreenshot,
      wallpaper,
      createdByAnonId: creatorAnonId || null,
    }).returning();

    if (creatorAnonId) {
      await db.insert(chatMembers).values({
        chatId: row.id,
        anonId: creatorAnonId,
        displayName: creatorName,
        avatarColor: creatorColor,
        role: "creator",
      }).onConflictDoNothing();
      await db.insert(messages).values({
        chatId: row.id,
        senderAnonId: "system",
        senderName: "System",
        senderColor: "#8696a0",
        kind: "system",
        content: `${creatorName} created this ${type === "dm" ? "1-to-1" : "group"} chat`,
      });
    }
    publish(code, "chat-created", { code });
    return NextResponse.json({ chat: row });
  } catch (e) {
    console.error("create chat", e);
    return NextResponse.json({ error: "Failed to create chat" }, { status: 500 });
  }
}

// GET /api/chats?codes=A,B,C — fetch summaries for sidebar
export async function GET(req: NextRequest) {
  try {
    const codesParam = new URL(req.url).searchParams.get("codes") ?? "";
    const codes = codesParam.split(",").map((c) => normalizeCode(c)).filter(Boolean).slice(0, 100);
    if (codes.length === 0) return NextResponse.json({ chats: [] });
    const rows = await db.select().from(chats).where(inArray(chats.code, codes));
    // attach last message + member count
    const out = [];
    for (const c of rows) {
      const last = await db.select().from(messages).where(eq(messages.chatId, c.id)).orderBy(desc(messages.createdAt)).limit(1);
      out.push({
        ...c,
        hasPasscode: !!c.passcodeHash,
        passcodeHash: undefined,
        lastMessage: last[0] ?? null,
      });
    }
    return NextResponse.json({ chats: out });
  } catch (e) {
    console.error("list chats", e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
