import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url).searchParams.get("url") ?? "";
    if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) {
      return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "FlashChatBot/1.0" }, redirect: "follow" });
    clearTimeout(t);
    if (!res.ok) return NextResponse.json({ error: "Fetch failed" }, { status: 502 });
    const html = await res.text();
    const slice = html.slice(0, 200000);
    const pick = (re: RegExp) => {
      const m = slice.match(re);
      return m ? m[1].slice(0, 300) : "";
    };
    const title = pick(/<title[^>]*>([^<]{1,200})<\/title>/i) || pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || new URL(url).hostname;
    const desc = pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || pick(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
    let image = pick(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (image && image.startsWith("/")) {
      try { image = new URL(image, url).toString(); } catch {}
    }
    return NextResponse.json({ title, description: desc.slice(0, 300), image, url });
  } catch (e) {
    return NextResponse.json({ error: "Preview failed" }, { status: 500 });
  }
}
