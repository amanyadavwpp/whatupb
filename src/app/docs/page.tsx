import Link from "next/link";
export default function DocsPage() {
  return (
    <main className="mx-auto max-w-3xl p-4 pb-20">
      <Link href="/" className="text-[13px] underline">← Back to app</Link>
      <h1 className="mt-2 text-3xl font-bold">📚 FlashChat — build, API, deploy, roadmap</h1>
      <p className="text-slate-500">Complete WhatsApp/Telegram-style chat • no login • rooms by code • Next.js + Postgres (Drizzle) • realtime via SSE + polling • WebRTC calls • PWA.</p>

      <section className="mt-4 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="text-lg font-bold">1. Folder structure</h2>
        <pre className="mt-2 overflow-x-auto rounded bg-black p-3 text-[12px] text-emerald-200">{`src/
  app/
    page.tsx                 → mounts <FlashChat/>
    c/[code]/page.tsx        → deep link /c/CODE auto-opens join
    api/
      chats/route.ts         → POST create, GET ?codes=
      chats/[code]/route.ts  → GET/PATCH/DELETE + POST?action=regenerate
      chats/[code]/join/     → POST join (passcode, approval, dm lock)
      chats/[code]/members/  → GET list + POST leave/remove/ban/approve/promote
      chats/[code]/messages/ → GET paginated ?before/?after + POST send
      chats/[code]/messages/[id]/ → PATCH edit, DELETE me/everyone
      .../[id]/react, .../[id]/star, /read, /typing, /presence, /events (SSE), /requests, /calls
      upload/ preview/ search/ admin/stats/ cron/cleanup/
  components/FlashChat.tsx   → entire UI (sidebar, chat, input, calls, modals)
  lib/server-utils.ts        → bus, rate-limit, code gen, malware hook
  lib/client-utils.ts        → identity, drafts, queue, sounds
  lib/e2ee.ts                → AES-GCM PBKDF2 from code/passcode
  db/schema.ts               → chats, members, messages, reactions, reads, stars, requests, blocks, calls
public/manifest.webmanifest + sw.js (offline shell, push)`}</pre>
      </section>

      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="text-lg font-bold">2. Setup (.env, Docker, run)</h2>
        <pre className="mt-2 overflow-x-auto rounded bg-black p-3 text-[12px] text-emerald-200">{`# .env
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db

# local
npm install
npx drizzle-kit push
npm run dev        # http://localhost:3000

# docker (app + postgres)
# docker-compose.yml:
services:
  db: { image: postgres:16, environment: { POSTGRES_PASSWORD: postgres, POSTGRES_DB: app_db }, volumes: [pg:/var/lib/postgresql/data] }
  app: { build: ., ports: ["3000:3000"], environment: { DATABASE_URL: postgresql://postgres:postgres@db:5432/app_db } }
docker compose up --build

# cron (hourly cleanup)
curl https://your-host/api/cron/cleanup
# Vercel Cron: vercel.json { "crons": [{ "path": "/api/cron/cleanup", "schedule": "0 * * * *" }] }`}</pre>
        <p className="mt-2 text-[13px]">.env.example: copy <code>DATABASE_URL</code> — no other secrets needed. Uploads go to <code>public/uploads</code> (swap to S3/R2 by changing <code>/api/upload</code> to putObject).</p>
      </section>

      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="text-lg font-bold">3. API & socket events</h2>
        <pre className="mt-2 overflow-x-auto rounded bg-black p-3 text-[12px] text-emerald-200">{`POST /api/chats {name,type,passcode,maxMembers,expiry,disappearingTimer,encrypted,approvalRequired,...}
GET  /api/chats?codes=A,B
GET  /api/chats/CODE            → {chat, pinned, hasPasscode, memberCount}
PATCH /api/chats/CODE {anonId,name,disappearingTimer,wallpaper,pinnedMessageId,newPasscode...} (admin)
POST /api/chats/CODE/join {anonId,displayName,avatarColor,passcode}
POST /api/chats/CODE/members {action:leave|remove|ban|unban|approve|reject|promote|demote|update-profile}
GET  /api/chats/CODE/messages?limit&before&after&anonId
POST /api/chats/CODE/messages {anonId,content,kind,replyToId,fileUrl,fileName,fileSize,fileMime}
PATCH/DELETE /api/chats/CODE/messages/ID
POST /api/chats/CODE/messages/ID/react {anonId,emoji} | /star | /read {anonId,messageIds}
GET+POST /typing {anonId,name} | /presence | /events (SSE text/event-stream)
GET  /api/chats/CODE/requests | /calls (WebRTC offer/answer polling)
POST /api/upload (multipart, 25MB, exe blocked) | GET /api/preview?url= | GET /api/search?q&codes
GET  /api/admin/stats | GET /api/cron/cleanup

Realtime (SSE types): connected, snapshot, message, message-edited, message-deleted,
reaction, read, typing, member-joined/left/removed/approved, chat-updated/closed/deleted/regenerated,
join-request, call{incoming/answered/ended/rejected/offer}
Fallback: clients poll /messages?after= every 2.5s + /typing + /presence every 3s.
Rate limits: create 10/min/IP, join 20/min/IP, messages 30/min/IP + flood guard.`}</pre>
      </section>

      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="text-lg font-bold">4. Deployment (Render / Railway / Vercel / VPS)</h2>
        <ul className="list-disc space-y-1 pl-5 text-[14px]">
          <li><b>Vercel + Neon/Supabase:</b> set DATABASE_URL, <code>npx drizzle-kit push</code>, deploy. Uploads need S3 (ephemeral FS). Add Vercel Cron for cleanup.</li>
          <li><b>Render/Railway:</b> Web service (npm run build && npm start) + Postgres plugin + disk for /uploads. Set env, healthcheck <code>/api/health</code>.</li>
          <li><b>VPS + Nginx + HTTPS:</b> <code>apt install nginx certbot postgres</code>, PM2 <code>npm start -- -p 3000</code>, Nginx reverse-proxy + <code>certbot --nginx</code>, cron <code>0 * * * * curl localhost:3000/api/cron/cleanup</code>.</li>
        </ul>
      </section>

      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="text-lg font-bold">5. Test checklist</h2>
        <ul className="list-disc pl-5 text-[14px]">
          <li>Create group + dm, copy code, QR, share link /c/CODE opens join.</li>
          <li>Join wrong passcode → 403; ban → blocked; dm third user → rejected; max members enforced.</li>
          <li>Send text, reply, forward, edit (24h), delete me/everyone, react, star, pin, mention @name highlights.</li>
          <li>Upload image (compressed), PDF, paste from clipboard, drag-drop, 26MB rejected, .exe blocked, cancel upload.</li>
          <li>Voice note records + waveform + speed; audio/video inline play; gallery zoom/swipe/download.</li>
          <li>Two browsers: typing…, online count, ticks turn blue on read, seen-by list, join/leave notices.</li>
          <li>Offline → queue → reconnect auto-sends + banner; disappearing timer deletes; expiry 1h closes; cleanup cron.</li>
          <li>E2EE on: ciphertext in DB (ENC1:…), lock icon, wrong key shows warning.</li>
          <li>Mobile 360px single-pane + back, safe-area, installable PWA, offline shell loads.</li>
          <li>Admin shows counts only, no content. Search finds across chats. Export txt/json works.</li>
        </ul>
      </section>

      <section className="mt-3 rounded-2xl bg-white p-4 shadow dark:bg-[#111b21]">
        <h2 className="text-lg font-bold">6. Roadmap (prioritized)</h2>
        <ol className="list-decimal pl-5 text-[14px]">
          <li>Redis pub/sub for multi-instance SSE + proper Socket.IO gateway.</li>
          <li>S3/R2 storage + virus-total scan + thumbnail service.</li>
          <li>Push via web-push + message search index (pg_trgm) + E2EE for files.</li>
          <li>Threads, polls, location share, scheduled messages.</li>
          <li>Group voice rooms (SFU LiveKit) + E2EE calls.</li>
        </ol>
      </section>
    </main>
  );
}
