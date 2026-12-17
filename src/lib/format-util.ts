// Shared formatting helpers (client)
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export function extractUrls(text: string): string[] {
  const re = /(https?:\/\/[^\s<>"')\]]+)/gi;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && out.length < 5) out.push(m[1].replace(/[.,;!?]+$/, ""));
  return out;
}
// mini markdown: **bold**, *italic*, ~strike~, `code`
export function renderRich(text: string, myName: string): string {
  let s = escapeHtml(text);
  // mentions
  s = s.replace(/@([\p{L}\p{N}_-]{1,30})/gu, (m, n) => {
    const isMe = myName && n.toLowerCase() === myName.toLowerCase();
    return `<span class="mention ${isMe ? "mention-me" : ""}">@${escapeHtml(n)}</span>`;
  });
  s = s.replace(/`([^`]{1,200})`/g, "<code class='rich-code'>$1</code>");
  s = s.replace(/\*\*([^*]{1,200})\*\*/g, "<b>$1</b>");
  s = s.replace(/(^|\s)\*([^*\n]{1,200})\*/g, "$1<i>$2</i>");
  s = s.replace(/~([^~\n]{1,200})~/g, "<s>$1</s>");
  // urls
  s = s.replace(/(https?:\/\/[^\s<>"')\]]+)/gi, (u) => {
    const clean = u.replace(/[.,;!?]+$/, "");
    const trail = u.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer" class="rich-link">${clean}</a>${trail}`;
  });
  return s.replace(/\n/g, "<br/>");
}
export async function compressImage(file: File, maxDim = 1600, quality = 0.82): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  let { width, height } = bmp;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  width = Math.round(width * scale); height = Math.round(height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, width, height);
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("compress failed"))), file.type.includes("png") ? "image/png" : "image/jpeg", quality));
  return { blob, width, height };
}
export function fileIcon(name: string): string {
  const e = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "avif"].includes(e)) return "🖼️";
  if (["mp4", "webm", "mov"].includes(e)) return "🎬";
  if (["mp3", "wav", "ogg", "m4a", "webm"].includes(e)) return "🎧";
  if (["pdf"].includes(e)) return "📕";
  if (["doc", "docx"].includes(e)) return "📝";
  if (["xls", "xlsx", "csv"].includes(e)) return "📊";
  if (["zip", "rar", "7z"].includes(e)) return "🗜️";
  if (["txt", "md"].includes(e)) return "📄";
  return "📎";
}
