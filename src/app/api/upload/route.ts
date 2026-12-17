import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { randomUUID } from "crypto";
import { isBlockedFile } from "@/lib/server-utils";

export const dynamic = "force-dynamic";

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file") as File | null;
    if (!file) return NextResponse.json({ error: "No file" }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "File too large (max 25 MB)." }, { status: 413 });
    const blocked = isBlockedFile(file.name, file.type);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 422 });
    // virus-scan hook: placeholder — reject EICAR test string
    const buf = Buffer.from(await file.arrayBuffer());
    const head = buf.slice(0, 4096).toString("utf8");
    if (head.includes("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR")) {
      return NextResponse.json({ error: "Malware scan blocked this file (EICAR signature)." }, { status: 422 });
    }
    if (head.includes("MZ") && file.name.toLowerCase().endsWith(".exe")) {
      return NextResponse.json({ error: "Executable blocked." }, { status: 422 });
    }
    const uploadDir = join(process.cwd(), "public", "uploads");
    await mkdir(uploadDir, { recursive: true });
    const ext = (file.name.split(".").pop() ?? "bin").slice(0, 10).replace(/[^a-zA-Z0-9]/g, "") || "bin";
    const fname = `${randomUUID()}.${ext}`;
    await writeFile(join(uploadDir, fname), buf);
    const url = `/uploads/${fname}`;
    return NextResponse.json({ url, name: file.name, size: file.size, mime: file.type || "application/octet-stream" });
  } catch (e) {
    console.error("upload", e);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
