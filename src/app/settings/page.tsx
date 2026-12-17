"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getIdentity, saveIdentity, AVATAR_COLORS, type Identity } from "@/lib/client-utils";

export default function SettingsPage() {
  const [id, setId] = useState<Identity | null>(null);
  const [settings, setSettings] = useState({ theme: "dark", lang: "en", notifSound: true, pushNotif: false, profanity: false, showOnline: true });
  useEffect(() => {
    setId(getIdentity());
    try {
      const raw = localStorage.getItem("flashchat.settings.v1");
      if (raw) setSettings((p) => ({ ...p, ...JSON.parse(raw) }));
    } catch (e) { void e; }
  }, []);
  const save = (patch: Partial<Identity>) => {
    if (!id) return;
    const n = { ...id, ...patch };
    setId(n); saveIdentity(n);
  };
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <Link href="/" className="text-[13px] underline">← Back to chats</Link>
      <h1 className="mt-2 text-2xl font-bold">⚙️ Settings</h1>
      <section className="mt-4 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="font-semibold">Profile (no login — stored locally)</h2>
        {!id ? <p>No identity yet. Open the app once.</p> : (
          <div className="mt-2 space-y-2">
            <input value={id.displayName} onChange={(e) => save({ displayName: e.target.value.slice(0, 40) })} className="w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10" placeholder="Display name" />
            <input value={id.statusLine} onChange={(e) => save({ statusLine: e.target.value.slice(0, 120) })} className="w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 dark:border-white/10" placeholder="Status line" />
            <div className="flex flex-wrap gap-1">{AVATAR_COLORS.map((c) => <button key={c} onClick={() => save({ avatarColor: c })} className="h-8 w-8 rounded-full" style={{ background: c }} aria-label={c} />)}</div>
            <div className="rounded bg-black/5 p-2 text-[13px] dark:bg-white/5">Recovery key: <b className="font-mono">{id.recoveryKey}</b><br />Anon ID: <span className="font-mono">{id.anonId}</span><br /><span className="text-slate-500">Save the key to recover your name/ID on another device (Settings → Recover).</span></div>
          </div>
        )}
      </section>
      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="font-semibold">Notifications & privacy</h2>
        <div className="mt-2 space-y-1 text-[14px]">
          {(Object.keys(settings) as (keyof typeof settings)[]).map((k) => (
            <label key={k} className="flex items-center justify-between rounded bg-black/5 px-2 py-1.5 dark:bg-white/5">
              <span>{k}</span>
              <input type="checkbox" checked={!!settings[k]} onChange={(e) => { const n = { ...settings, [k]: e.target.checked }; setSettings(n); localStorage.setItem("flashchat.settings.v1", JSON.stringify(n)); }} />
            </label>
          ))}
        </div>
      </section>
      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="font-semibold">Storage & export</h2>
        <p className="text-[13px] text-slate-500">Local: ~{(typeof window !== "undefined" ? (JSON.stringify(localStorage).length / 1024).toFixed(1) : "?")} KB • Uploads live in /uploads (25MB max, executables blocked, EICAR hook).</p>
        <div className="mt-2 flex gap-2">
          <button onClick={() => { if (confirm("Clear all local data?")) { localStorage.clear(); sessionStorage.clear(); location.reload(); } }} className="rounded bg-red-500/10 px-3 py-1.5 text-red-500">Clear local data</button>
          <Link href="/admin" className="rounded bg-black/5 px-3 py-1.5 dark:bg-white/10">Admin stats</Link>
          <Link href="/docs" className="rounded bg-black/5 px-3 py-1.5 dark:bg-white/10">Docs</Link>
        </div>
      </section>
    </main>
  );
}
