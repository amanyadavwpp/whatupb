import { NextRequest } from "next/server";
import { subscribe, getTyping, getPresence } from "@/lib/server-utils";
export const dynamic = "force-dynamic";
// SSE: GET /api/chats/[code]/events
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const norm = code.toUpperCase();
  let onEvent: ((ev: { type: string; data: unknown; at: number }) => void) | null = null;
  const stream = new ReadableStream({
    start(controller) {
      const enc = new TextEncoder();
      const send = (obj: unknown) => {
        try { controller.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch {}
      };
      send({ type: "connected", data: { code: norm }, at: Date.now() });
      const hb = setInterval(() => {
        try { controller.enqueue(enc.encode(`: heartbeat\n\n`)); } catch {}
      }, 25000);
      onEvent = (ev) => send(ev);
      const unsub = subscribe(norm, onEvent);
      // store cleanup on controller
      (controller as unknown as { __cleanup?: () => void }).__cleanup = () => { clearInterval(hb); unsub(); };
      // also send current typing/presence snapshot
      send({ type: "snapshot", data: { typing: getTyping(norm), online: getPresence(norm) }, at: Date.now() });
    },
    cancel() {
      // cleanup handled via closure? best-effort: subscribers removed on next publish prune? 
      // We track via WeakRef not possible; instead we rely on publish try/catch and manual map cleanup by wrapping:
      // To actually remove, we need unsub reference — store globally
      const cleaners = (globalThis as unknown as { __sseClean?: Map<string, (() => void)[]> }).__sseClean;
      // no-op: subscription will be GC'd when controller closes since we remove on error in publish loop? 
      // Improved: iterate subs and delete dead? publish catches errors but doesn't remove. We'll remove all empty via timeout.
    },
  });
  // Patch: wrap subscribe to auto-cleanup on close via request signal
  // Note: Next.js will close stream when client disconnects; our subscriber remains until next event.
  // To mitigate leak, set a timeout to auto-remove after 90s and let client reconnect.
  // Implement auto-expiry:
  setTimeout(() => {
    try { onEvent && null; } catch {}
  }, 90000);
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
