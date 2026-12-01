// Academorix file contract:
// Purpose: made-up fragmented MP4 files shaped like the venue recorder's (ftyp, empty moov with mvex, moof + mdat fragments, an mfra index) and a reader of what a joined file says, for the join's tests.
// Boundary: tests only; text bytes in boxes, never video; no Encore runtime.
// Runtime: vitest (plain or encore test)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

const enc = new TextEncoder();

export function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}
export function u64(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n);
  return b;
}
export function cat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
export const box = (type: string, ...payload: Uint8Array[]) => {
  const body = cat(payload);
  return cat([u32(body.length + 8), enc.encode(type), body]);
};
export const full = (type: string, version: number, flags: number, ...payload: Uint8Array[]) =>
  box(type, u32(((version & 0xff) << 24) | (flags & 0xffffff)), ...payload);

const TIMESCALE = 1000;
const SAMPLE_MS = 40;

export function moov(opts: { codec?: string; mvex?: boolean } = {}): Uint8Array {
  const stsd = full("stsd", 0, 0, u32(1), box("avc1", enc.encode(opts.codec ?? "settings-a")));
  const trak = box(
    "trak",
    full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(0)),
    box(
      "mdia",
      full("mdhd", 0, 0, u32(0), u32(0), u32(TIMESCALE), u32(0)),
      box("minf", box("stbl", stsd)),
    ),
  );
  const mvex = box(
    "mvex",
    full("mehd", 0, 0, u32(999_999)),
    full("trex", 0, 0, u32(1), u32(1), u32(SAMPLE_MS), u32(0), u32(0)),
  );
  return box(
    "moov",
    full("mvhd", 0, 0, u32(0), u32(0), u32(TIMESCALE)),
    trak,
    ...(opts.mvex === false ? [] : [mvex]),
  );
}

/** One fragment: a moof (sequence, decode time, 3 samples) and its mdat. */
export function fragment(
  seq: number,
  tfdt: number,
  data: string,
  opts: { tfdtV1?: boolean; baseOffset?: boolean } = {},
) {
  const payload = enc.encode(data);
  const sizes = [1, 1, payload.length - 2];
  const build = (offset: number) =>
    box(
      "moof",
      full("mfhd", 0, 0, u32(seq)),
      box(
        "traf",
        opts.baseOffset
          ? full("tfhd", 0, 0x01, u32(1), u64(0n))
          : full("tfhd", 0, 0x020000, u32(1)),
        opts.tfdtV1 ? full("tfdt", 1, 0, u64(BigInt(tfdt))) : full("tfdt", 0, 0, u32(tfdt)),
        full(
          "trun",
          0,
          0x000301,
          u32(3),
          u32(offset),
          ...sizes.flatMap((s) => [u32(SAMPLE_MS), u32(s)]),
        ),
      ),
    );
  const probe = build(0);
  return cat([build(probe.length + 8), box("mdat", payload)]);
}

export const ftyp = () => box("ftyp", enc.encode("isom"), u32(512), enc.encode("isomiso6"));

/** A recorder file: ftyp, moov, two fragments (decode times from 0), an index at the end. */
export function file(tag: string, opts: { codec?: string; tfdtV1?: boolean } = {}): Uint8Array {
  return cat([
    ftyp(),
    moov(opts),
    fragment(1, 0, `${tag}-frag-1`, opts),
    fragment(2, 3 * SAMPLE_MS, `${tag}-frag-2`, opts),
    box("mfra", full("mfro", 0, 0, u32(16))),
  ]);
}

interface TopBox {
  type: string;
  at: number;
  end: number;
}
export function tops(b: Uint8Array, from = 0, to = b.length): TopBox[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: TopBox[] = [];
  let at = from;
  while (at < to) {
    const size = dv.getUint32(at);
    out.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), at, end: at + size });
    at += size;
  }
  return out;
}
export const kid = (b: Uint8Array, parent: TopBox, type: string) => {
  const found = tops(b, parent.at + 8, parent.end).find((x) => x.type === type);
  if (!found) throw new Error(`no ${type}`);
  return found;
};

/** What each fragment of the joined file says: sequence, decode time, data offset check, its payload. */
export function fragments(out: Uint8Array) {
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const top = tops(out);
  const list: {
    seq: number;
    tfdtVersion: number;
    tfdt: bigint;
    offsetOk: boolean;
    data: string;
  }[] = [];
  top.forEach((t, i) => {
    if (t.type !== "moof") return;
    const mdat = top[i + 1];
    if (!mdat || mdat.type !== "mdat") throw new Error("moof without mdat");
    const mfhd = kid(out, t, "mfhd");
    const traf = kid(out, t, "traf");
    const tfdt = kid(out, traf, "tfdt");
    const trun = kid(out, traf, "trun");
    const version = out[tfdt.at + 8] ?? 0;
    list.push({
      seq: dv.getUint32(mfhd.at + 12),
      tfdtVersion: version,
      tfdt: version === 1 ? dv.getBigUint64(tfdt.at + 12) : BigInt(dv.getUint32(tfdt.at + 12)),
      offsetOk: t.at + dv.getInt32(trun.at + 16) === mdat.at + 8,
      data: new TextDecoder().decode(out.subarray(mdat.at + 8, mdat.end)),
    });
  });
  return list;
}
