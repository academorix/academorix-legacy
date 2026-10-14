import { randomBytes } from "node:crypto";

/*
 * UUIDv7 (RFC 9562): 48-bit Unix-millisecond timestamp, version 7, variant 10, random tail.
 * Time-ordered, so B-tree primary-key inserts stay append-mostly.
 */

let lastMs = 0;
let seq = 0;

export function uuidv7(now: number = Date.now()): string {
  // A monotonic 12-bit counter in rand_a keeps ids ordered within one millisecond.
  if (now === lastMs) seq = (seq + 1) & 0xfff;
  else {
    lastMs = now;
    seq = randomBytes(2).readUInt16BE(0) & 0x7ff;
  }
  const b = randomBytes(16);
  b.writeUIntBE(now, 0, 6);
  b[6] = 0x70 | (seq >> 8);
  b[7] = seq & 0xff;
  b[8] = 0x80 | (b[8]! & 0x3f);
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Milliseconds encoded in a UUIDv7 (for cursors and debugging). */
export function uuidv7Time(id: string): number {
  return Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16);
}
