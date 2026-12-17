import { NextRequest, NextResponse } from "next/server";
import { setTyping, getTyping, sanitizeText } from "@/lib/server-utils";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const anonId = sanitizeText(body.anonId ?? "", 64);
    const name = sanitizeText(body.name ?? "Someone", 40);
    if (!anonId) return NextResponse.json({ error: "Missing" }, { status: 400 });
    setTyping(code, anonId, name);
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "Failed" }, { status: 500 }); }
}
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  return NextResponse.json({ typing: getTyping(code) });
}
