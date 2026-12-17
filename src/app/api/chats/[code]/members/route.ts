import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { chats, chatMembers, messages, joinRequests } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { normalizeCode, sanitizeText, publish, getPresence } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

async function getChat(code: string) {
  const rows = await db.select().from(chats).where(eq(chats.code, normalizeCode(code))).limit(1);
  return rows[0] ?? null;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
    const presence = getPresence(chat.code);
    const onlineSet = new Set(presence.map((p) => p.anonId));
    const safe = members.map((m) => ({
      anonId: m.anonId, displayName: m.displayName, avatarColor: m.avatarColor,
      role: m.role, banned: m.banned, statusLine: m.statusLine,
      lastSeenAt: m.lastSeenAt, online: onlineSet.has(m.anonId),
    }));
    const pending = await db.select().from(joinRequests).where(eq(joinRequests.chatId, chat.id));
    return NextResponse.json({ members: safe, pending: pending.filter((p) => p.status === "pending"), onlineCount: onlineSet.size });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

// POST actions: leave | remove | ban | unban | approve | reject | promote | update-profile
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const chat = await getChat(code);
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const action = body.action as string;
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const targetAnonId = sanitizeText(body.targetAnonId ?? "", 64);
    const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chat.id));
    const me = members.find((m) => m.anonId === anonId);
    if (!me && action !== "update-profile") return NextResponse.json({ error: "Join first" }, { status: 403 });

    if (action === "leave") {
      await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chat.id), eq(chatMembers.anonId, anonId)));
      await db.insert(messages).values({ chatId: chat.id, senderAnonId: "system", senderName: "System", senderColor: "#8696a0", kind: "system", content: `${me?.displayName ?? "Someone"} left the chat` });
      publish(chat.code, "member-left", { anonId });
      publish(chat.code, "message", { hint: "new" });
      return NextResponse.json({ ok: true });
    }
    if (action === "update-profile") {
      const displayName = sanitizeText(body.displayName ?? "", 40);
      const statusLine = sanitizeText(body.statusLine ?? "", 120);
      const avatarColor = sanitizeText(body.avatarColor ?? "", 16);
      const showOnline = typeof body.showOnline === "boolean" ? body.showOnline : undefined;
      const patch: Record<string, unknown> = {};
      if (displayName) patch.displayName = displayName;
      if (typeof body.statusLine === "string") patch.statusLine = statusLine;
      if (avatarColor) patch.avatarColor = avatarColor;
      if (showOnline !== undefined) patch.showOnline = showOnline;
      if (me) {
        await db.update(chatMembers).set(patch as typeof chatMembers.$inferInsert).where(eq(chatMembers.id, me.id));
        publish(chat.code, "member-updated", { anonId });
      }
      return NextResponse.json({ ok: true });
    }
    const isAdmin = me && (me.role === "creator" || me.role === "admin");
    if (["remove", "ban", "unban", "approve", "reject", "promote", "demote"].includes(action) && !isAdmin) {
      return NextResponse.json({ error: "Admin only" }, { status: 403 });
    }
    if (action === "remove") {
      await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chat.id), eq(chatMembers.anonId, targetAnonId)));
      await db.insert(messages).values({ chatId: chat.id, senderAnonId: "system", senderName: "System", senderColor: "#8696a0", kind: "system", content: `A member was removed by ${me?.displayName}` });
      publish(chat.code, "member-removed", { targetAnonId });
      publish(chat.code, "message", { hint: "new" });
      return NextResponse.json({ ok: true });
    }
    if (action === "ban") {
      const t = members.find((m) => m.anonId === targetAnonId);
      if (t) await db.update(chatMembers).set({ banned: true }).where(eq(chatMembers.id, t.id));
      else await db.insert(chatMembers).values({ chatId: chat.id, anonId: targetAnonId, displayName: "Banned", avatarColor: "#999", banned: true, role: "member" });
      publish(chat.code, "member-banned", { targetAnonId });
      return NextResponse.json({ ok: true });
    }
    if (action === "unban") {
      const t = members.find((m) => m.anonId === targetAnonId);
      if (t) await db.update(chatMembers).set({ banned: false }).where(eq(chatMembers.id, t.id));
      return NextResponse.json({ ok: true });
    }
    if (action === "approve") {
      const t = members.find((m) => m.anonId === targetAnonId);
      if (t) await db.update(chatMembers).set({ role: "member" }).where(eq(chatMembers.id, t.id));
      const reqs = await db.select().from(joinRequests).where(eq(joinRequests.chatId, chat.id));
      for (const r of reqs.filter((r) => r.anonId === targetAnonId && r.status === "pending")) {
        await db.update(joinRequests).set({ status: "approved" }).where(eq(joinRequests.id, r.id));
      }
      await db.insert(messages).values({ chatId: chat.id, senderAnonId: "system", senderName: "System", senderColor: "#8696a0", kind: "system", content: `${t?.displayName ?? "A member"} was approved and joined` });
      publish(chat.code, "member-approved", { targetAnonId });
      publish(chat.code, "message", { hint: "new" });
      return NextResponse.json({ ok: true });
    }
    if (action === "reject") {
      await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chat.id), eq(chatMembers.anonId, targetAnonId)));
      const reqs = await db.select().from(joinRequests).where(eq(joinRequests.chatId, chat.id));
      for (const r of reqs.filter((r) => r.anonId === targetAnonId && r.status === "pending")) {
        await db.update(joinRequests).set({ status: "rejected" }).where(eq(joinRequests.id, r.id));
      }
      publish(chat.code, "member-rejected", { targetAnonId });
      return NextResponse.json({ ok: true });
    }
    if (action === "promote") {
      if (me?.role !== "creator") return NextResponse.json({ error: "Creator only" }, { status: 403 });
      const t = members.find((m) => m.anonId === targetAnonId);
      if (t) await db.update(chatMembers).set({ role: "admin" }).where(eq(chatMembers.id, t.id));
      publish(chat.code, "member-updated", { targetAnonId });
      return NextResponse.json({ ok: true });
    }
    if (action === "demote") {
      if (me?.role !== "creator") return NextResponse.json({ error: "Creator only" }, { status: 403 });
      const t = members.find((m) => m.anonId === targetAnonId);
      if (t) await db.update(chatMembers).set({ role: "member" }).where(eq(chatMembers.id, t.id));
      publish(chat.code, "member-updated", { targetAnonId });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
