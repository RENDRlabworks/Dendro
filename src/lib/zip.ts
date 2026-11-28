/** Reads a .zip in the browser with the built-in DecompressionStream: enough for a zipped session folder (the main
 *  .jsonl, subagents/ and screenshots). Stored and deflated entries only; no encryption, no zip64. */

export type ZipFile = { name: string; data: Uint8Array };

const inflate = async (raw: Uint8Array) => {
  const ds = new DecompressionStream("deflate-raw");
  const buf = await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
};

export async function unzip(file: Blob): Promise<ZipFile[]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  /* the end-of-central-directory record sits in the last 64 KB */
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This doesn't look like a zip file.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: ZipFile[] = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/") || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + size);
    if (method === 0) out.push({ name, data: raw });
    else if (method === 8) out.push({ name, data: await inflate(raw) });
  }
  return out;
}

/** Zip entries as Files, so they go through the same path as picked files */
export async function zipToFiles(file: File): Promise<File[]> {
  const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" };
  return (await unzip(file)).map((z) => {
    const ext = z.name.split(".").pop()?.toLowerCase() ?? "";
    const f = new File([z.data as BlobPart], z.name.split("/").pop() || z.name, { type: MIME[ext] ?? "" });
    Object.defineProperty(f, "dendroPath", { value: z.name });
    return f;
  });
}
