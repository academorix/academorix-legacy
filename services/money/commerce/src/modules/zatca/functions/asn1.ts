/*
 * Just enough DER (X.690) to write a PKCS#10 CSR and read an X.509 certificate's outer
 * structure — ZATCA onboarding needs both and node:crypto builds neither. Writers return
 * complete TLVs; `parse` returns one TLV's tag and body offsets.
 */

function lengthBytes(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const out: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff);
  return Buffer.from([0x80 | out.length, ...out]);
}

export const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), lengthBytes(body.length), body]);
};

export const seq = (...parts: Buffer[]) => tlv(0x30, ...parts);
export const set = (...parts: Buffer[]) => tlv(0x31, ...parts);
export const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, "utf8"));
export const printable = (s: string) => tlv(0x13, Buffer.from(s, "ascii"));
export const octets = (b: Buffer) => tlv(0x04, b);
export const bits = (b: Buffer) => tlv(0x03, Buffer.from([0]), b);
export const bool = (v: boolean) => tlv(0x01, Buffer.from([v ? 0xff : 0]));
/** Context-specific constructed tag `[n]` (EXPLICIT, or IMPLICIT SET OF / SEQUENCE). */
export const ctx = (n: number, ...parts: Buffer[]) => tlv(0xa0 | n, ...parts);
export const utcTime = (d: Date) =>
  tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, "").slice(2, 14) + "Z", "ascii"));

/** A non-negative INTEGER from a number or big-endian bytes (a leading 0 keeps it positive). */
export function int(v: number | Buffer): Buffer {
  const hex = typeof v === "number" ? v.toString(16) : "";
  let b = typeof v === "number" ? Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex") : v;
  while (b.length > 1 && b[0] === 0 && b[1]! < 0x80) b = b.subarray(1);
  if (b[0]! >= 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
}

export function oid(dotted: string): Buffer {
  const [a, b, ...rest] = dotted.split(".").map(Number);
  const out = [a! * 40 + b!];
  for (const n of rest) {
    const chunk: number[] = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128))
      chunk.unshift(0x80 | (v & 0x7f));
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

export interface Node {
  tag: number;
  /** Offset of the body (after tag + length) and of the byte after it. */
  start: number;
  end: number;
  /** The whole TLV. */
  raw: Buffer;
  body: Buffer;
}

export function parse(buf: Buffer, at = 0): Node {
  const tag = buf[at]!;
  let len = buf[at + 1]!;
  let start = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[start + i]!;
    start += n;
  }
  const end = start + len;
  if (end > buf.length) throw new Error("DER: length past the end");
  return { tag, start, end, raw: buf.subarray(at, end), body: buf.subarray(start, end) };
}

/** The TLVs inside a constructed node. */
export function children(n: Node): Node[] {
  const out: Node[] = [];
  for (let at = 0; at < n.body.length;) {
    const c = parse(n.body, at);
    out.push(c);
    at = c.end;
  }
  return out;
}

export const PEM = (label: string, der: Buffer) =>
  `-----BEGIN ${label}-----\n${der
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\n")}\n-----END ${label}-----\n`;
