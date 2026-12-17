"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
export default function AdminPage() {
  const [stats, setStats] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/admin/stats").then((r) => r.json()).then(setStats).catch(() => setErr("Failed"));
  }, []);
  const mb = stats ? (Number(stats.storageBytes ?? 0) / 1024 / 1024).toFixed(2) : "—";
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <Link href="/" className="text-[13px] underline">← Back</Link>
      <h1 className="mt-2 text-2xl font-bold">📊 Admin / analytics (privacy-preserving)</h1>
      <p className="text-[13px] text-slate-500">No message content visible. Counts only.</p>
      {err && <p className="text-red-500">{err}</p>}
      {!stats ? <div className="mt-4 space-y-2"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div> : (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[["Active chats", stats.activeChats], ["Active 24h", stats.activeLast24h], ["Total messages", stats.totalMessages], ["Total members", stats.totalMembers], ["Storage used", `${mb} MB`]].map(([k, v]) => (
            <div key={k as string} className="rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]"><div className="text-[12px] text-slate-500">{k}</div><div className="text-2xl font-bold">{String(v)}</div></div>
          ))}
        </div>
      )}
      <div className="mt-3 rounded-2xl bg-white p-4 text-[13px] shadow dark:bg-[#111b21]">
        <b>Cron cleanup:</b> <code>GET /api/cron/cleanup</code> — deletes expired chats, disappearing messages, 30-day inactive. Run hourly via cron/Vercel Cron.
        <br /><button onClick={async () => { const r = await fetch("/api/cron/cleanup").then((x) => x.json()); alert(JSON.stringify(r)); }} className="mt-2 rounded bg-black/5 px-3 py-1.5 dark:bg-white/10">Run cleanup now</button>
      </div>
    </main>
  );
}
