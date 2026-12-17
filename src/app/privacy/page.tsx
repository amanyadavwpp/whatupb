import Link from "next/link";
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <Link href="/" className="text-[13px] underline">← Back</Link>
      <h1 className="mt-2 text-2xl font-bold">🔒 Privacy policy (short & honest)</h1>
      <div className="mt-3 space-y-3 rounded-2xl bg-white p-4 text-[14px] shadow dark:bg-[#111b21]">
        <p><b>No accounts, no tracking.</b> We store only: anonymous random ID, display name you choose, chat codes you join, and messages/files you send. No email, no phone, no IP logs kept long-term.</p>
        <p><b>Codes are unguessable</b> (8+ chars, A–Z/2–9). Optional passcode + optional end-to-end encryption (AES-GCM via WebCrypto, key derived from code/passcode — server only sees ciphertext).</p>
        <p><b>Files:</b> 25MB max, executables blocked, EICAR malware-scan hook, auto-delete with expired/inactive chats (cron <code>/api/cron/cleanup</code> deletes expired chats, disappearing messages, 30-day inactive).</p>
        <p><b>Controls:</b> report/block users, flood + profanity filter, admin remove/ban, clear-for-me / delete-for-everyone, disappearing timers, sensitive-chat mode (best-effort no-forward/screenshot hint).</p>
        <p><b>Realtime:</b> presence/typing heartbeats kept in memory ~45s, not logged. Push notifications are opt-in via browser API only.</p>
        <p><b>Your rights:</b> leave anytime, clear local data in Settings, export .txt/.json, recovery key to move identity across devices.</p>
        <p className="text-slate-500">Contact: run your own instance — see /docs for Docker + deployment. No third-party analytics in this build.</p>
      </div>
    </main>
  );
}
