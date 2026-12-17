import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers, joinRequests, messages } from "@/db/schema";
import { eq, and, count } from "drizzle-orm";
import { normalizeCode, sanitizeText, hashPasscode, rateLimit, getClientIp, publish } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const norm = normalizeCode(code);
    const ip = getClientIp(req);
    const rl = rateLimit(`join:${ip}`, 20, 60_000);
    if (!rl.ok) return NextResponse.json({ error: "Too many join attempts. Slow down." }, { status: 429 });
    const rows = await db.select().from(chats).where(eq(chats.code, norm)).limit(1);
    const chat = rows[0];
    if (!chat) return NextResponse.json({ error: "Invalid code. Check and retry." }, { status: 404 });
    if (chat.closed) return NextResponse.json({ error: "This chat is closed." }, { status: 410 });
    if (chat.expiresAt && new Date(chat.expiresAt).getTime() < Date.now()) return NextResponse.json({ error: "This chat expired." }, { status: 410 });

    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const displayName = sanitizeText(body.displayName ?? "Guest", 40) || "Guest";
    const avatarColor = sanitizeText(body.avatarColor ?? "#25D366", 16) || "#25D366";
    const passcode = typeof body.passcode === "string" ? body.passcode : "";
    if (!anonId) return NextResponse.json({ error: "anonId required" }, { status: 400 });

    if (chat.passcodeHash) {
      if (!passcode || hashPasscode(passcode) !== chat.passcodeHash) {
        return NextResponse.json({ error: "Wrong passcode." }, { status: 403 });
      }
    }
    const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
    const existing = members.find((m) => m.anonId === anonId);
    if (existing) {
      if (existing.banned) return NextResponse.json({ error: "You are banned from this chat." }, { status: 403 });
      await db.update(chatMembers).set({ displayName, avatarColor, heartbeatAt: new Date(), lastSeenAt: new Date() }).where(eq(chatMembers.id, existing.id));
      return NextResponse.json({ ok: true, chat: { ...chat, passcodeHash: undefined }, role: existing.role, rejoined: true });
    }
    const activeCount = members.filter((m) => !m.banned && m.role !== "pending").length;
    if (activeCount >= chat.maxMembers) return NextResponse.json({ error: `Chat is full (max ${chat.maxMembers}).` }, { status: 403 });
    if (chat.type === "dm" && activeCount >= 2) return NextResponse.json({ error: "1-to-1 chat already has 2 people." }, { status: 403 });

    const bannedRow = members.find((m) => m.anonId === anonId && m.banned);
    if (bannedRow) return NextResponse.json({ error: "You are banned." }, { status: 403 });

    if (chat.approvalRequired) {
      // check if creator/admin is joining? first member already creator. Others go pending
      const isFirst = members.length === 0;
      if (!isFirst) {
        await db.insert(chatMembers).values({ chatId: chat.id, anonId, displayName, avatarColor, role: "pending" }).onConflictDoNothing();
        const existingReq = await db.select().from(joinRequests).where(eq(joinRequests.chatId, chat.id));
        if (!existingReq.find((r) => r.anonId === anonId && r.status === "pending")) {
          await db.insert(joinRequests).values({ chatId: chat.id, anonId, displayName, avatarColor, status: "pending" });
        }
        publish(chat.code, "join-request", { anonId, displayName });
        return NextResponse.json({ ok: true, pending: true, message: "Request sent. Wait for approval." });
      }
    }

    await db.insert(chatMembers).values({ chatId: chat.id, anonId, displayName, avatarColor, role: members.length === 0 ? "creator" : "member" }).onConflictDoNothing();
    await db.insert(messages).values({
      chatId: chat.id, senderAnonId: "system", senderName: "System", senderColor: "#8696a0", kind: "system", content: `${displayName} joined the chat`,
    });
    publish(chat.code, "member-joined", { anonId, displayName });
    publish(chat.code, "message", { hint: "new" });
    return NextResponse.json({ ok: true, chat: { ...chat, passcodeHash: undefined } });
  } catch (e) {
    console.error("join", e);
    return NextResponse.json({ error: "Join failed" }, { status: 500 });
  }
}
