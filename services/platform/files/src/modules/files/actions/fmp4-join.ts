// Academorix file contract:
// Purpose: joins the venue recorder's fragmented MP4 files of one session into one fragmented MP4 (the session's match video), streaming, without decoding or re-encoding.
// Boundary: pure (no Encore runtime, no storage, no network); bytes in, bytes out. Never logs or keeps a byte of video.
// Runtime: vitest (plain)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

import { createHash } from "node:crypto";

/*
 * The venue recorder writes a session as files of at most 15 minutes, each its own fragmented MP4 (ffmpeg
 * `+frag_keyframe+empty_moov+default_base_moof`: ftyp, an empty moov, then moof + mdat pairs). The match video is one
 * file, so the files are joined: the first file's ftyp and moov, then every file's moof + mdat pairs in order, with
 *
 *  - each moof's sequence number counted on from the first file (mfhd);
 *  - each track's decode times moved so the files follow one another on one timeline, keeping a real gap between two
 *    files (from when each started) and never going back (tfdt, written as version 1 so a large time always fits);
 *  - the sample data offsets moved by however much the moof grew (they count from the start of the moof);
 *  - indexes that only describe one file (sidx, mfra) and any other top-level box left out; the moov's fragment
 *    duration (mehd), which would cut the video at the first file, set to "unknown".
 *
 * Files are joined only while they are the same picture: the same tracks with the same timescales and the same
 * sample descriptions (codec settings). A file that differs (the camera's settings changed) ends the join there: the
 * match video is the files before it, and `result().stopped` says why. A file this cannot read safely (not
 * fragmented, absolute data offsets, a moof with no decode time) is refused as the first file and ends the join as a
 * later one.
 */

/** Why a join could not start or stopped early. */
export class Mp4JoinError extends Error {
  constructor(
    readonly reason: "not_fragmented" | "unsupported_box" | "truncated" | "too_large_box",
    detail: string,
  ) {
    super(`fmp4 join: ${reason} (${detail})`);
  }
}

/** One file of the session, opened only when its turn comes; `startedAtMs` is when its recording started. */
export interface Mp4JoinPiece {
  open: () => Promise<AsyncIterable<Uint8Array>>;
  startedAtMs: number;
}

export interface Mp4JoinResult {
  /** How many files went into the match video (from the first). */
  joined: number;
  /** Why the join ended before the last file, or null when every file went in. */
  stopped: "settings_changed" | "unreadable" | null;
}

/** A box other than the media data is read whole; none of the ones kept is ever this large. */
const MAX_BOX_BYTES = 16 * 1024 * 1024;
/**
 * One fragment's media data (one group of pictures, a second or two) is read whole too, so a file that breaks off
 * never leaves half a fragment in the joined file. A larger one is not a recorder's fragment.
 */
const MAX_FRAGMENT_BYTES = 64 * 1024 * 1024;
/** How much of a skipped box is read at a time. */
const PASS_BYTES = 1024 * 1024;

const MOOV = "moov";
const MOOF = "moof";
const MDAT = "mdat";

/** Reads an async byte stream as boxes (chunks kept as they come; joined only when taken). */
class Reader {
  private chunks: Uint8Array[] = [];
  private length = 0;
  private done = false;
  private readonly it: AsyncIterator<Uint8Array>;

  constructor(src: AsyncIterable<Uint8Array>) {
    this.it = src[Symbol.asyncIterator]();
  }

  /** At least `n` bytes buffered, unless the stream ended first; answers whether they are. */
  async fill(n: number): Promise<boolean> {
    while (this.length < n && !this.done) {
      const next = await this.it.next();
      if (next.done) this.done = true;
      else if (next.value.length) {
        this.chunks.push(next.value);
        this.length += next.value.length;
      }
    }
    return this.length >= n;
  }

  /** The next `n` bytes (at most what is buffered). */
  take(n: number): Uint8Array {
    const want = Math.min(n, this.length);
    const parts: Uint8Array[] = [];
    let got = 0;
    while (got < want) {
      const c = this.chunks[0];
      if (!c) break;
      const k = Math.min(c.length, want - got);
      parts.push(c.subarray(0, k));
      got += k;
      if (k === c.length) this.chunks.shift();
      else this.chunks[0] = c.subarray(k);
    }
    this.length -= got;
    return parts.length === 1 && parts[0] ? parts[0] : concat(parts);
  }

  /** `n` bytes in pieces of at most PASS_BYTES. */
  async *pass(n: number): AsyncGenerator<Uint8Array> {
    let left = n;
    while (left > 0) {
      if (!this.length && !(await this.fill(1)))
        throw new Mp4JoinError("truncated", "a box ended early");
      const k = Math.min(left, this.length, PASS_BYTES);
      left -= k;
      yield this.take(k);
    }
  }

  async atEnd(): Promise<boolean> {
    return !(await this.fill(1));
  }
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const typeAt = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

interface BoxHead {
  type: string;
  /** The header's length (8, or 16 with a 64-bit size). */
  head: number;
  /** The whole box's length, or Infinity for "to the end of the file". */
  size: number;
}

async function readHead(r: Reader): Promise<{ head: BoxHead; bytes: Uint8Array } | null> {
  if (await r.atEnd()) return null;
  if (!(await r.fill(8))) throw new Mp4JoinError("truncated", "box header");
  const first = r.take(8);
  const size32 = view(first).getUint32(0);
  const type = typeAt(first, 4);
  if (size32 === 1) {
    if (!(await r.fill(8))) throw new Mp4JoinError("truncated", "large box header");
    const ext = r.take(8);
    const size = Number(view(ext).getBigUint64(0));
    if (!Number.isSafeInteger(size) || size < 16) throw new Mp4JoinError("truncated", type);
    return { head: { type, head: 16, size }, bytes: concat([first, ext]) };
  }
  if (size32 === 0) return { head: { type, head: 8, size: Infinity }, bytes: first };
  if (size32 < 8) throw new Mp4JoinError("truncated", type);
  return { head: { type, head: 8, size: size32 }, bytes: first };
}

async function readWhole(
  r: Reader,
  h: BoxHead,
  headBytes: Uint8Array,
  max = MAX_BOX_BYTES,
): Promise<Uint8Array> {
  if (!Number.isFinite(h.size) || h.size > max) throw new Mp4JoinError("too_large_box", h.type);
  const rest = h.size - h.head;
  if (!(await r.fill(rest))) throw new Mp4JoinError("truncated", h.type);
  return concat([headBytes, r.take(rest)]);
}

async function skip(r: Reader, h: BoxHead): Promise<void> {
  for await (const part of r.pass(h.size - h.head)) void part;
}

/** The children of a box held whole: [type, start, end] with offsets into `b`. */
function children(
  b: Uint8Array,
  from: number,
  to: number,
): { type: string; at: number; end: number }[] {
  const out: { type: string; at: number; end: number }[] = [];
  let at = from;
  const dv = view(b);
  while (at + 8 <= to) {
    let size = dv.getUint32(at);
    const type = typeAt(b, at + 4);
    if (size === 1) {
      if (at + 16 > to) throw new Mp4JoinError("truncated", type);
      size = Number(dv.getBigUint64(at + 8));
    } else if (size === 0) size = to - at;
    if (!Number.isSafeInteger(size) || size < 8 || at + size > to)
      throw new Mp4JoinError("truncated", type);
    out.push({ type, at, end: at + size });
    at += size;
  }
  return out;
}

const headOf = (b: Uint8Array, at: number) => (view(b).getUint32(at) === 1 ? 16 : 8);
const child = (b: Uint8Array, box: { at: number; end: number }, type: string) =>
  children(b, box.at + headOf(b, box.at), box.end).find((c) => c.type === type);

/** What a moov says about each track: its timescale, its default sample duration and the signature of its picture. */
interface MoovFacts {
  signature: string;
  timescale: Map<number, number>;
  defaultDuration: Map<number, number>;
}

function moovFacts(moov: Uint8Array): MoovFacts {
  const dv = view(moov);
  const timescale = new Map<number, number>();
  const defaultDuration = new Map<number, number>();
  const sig: string[] = [];
  const kids = children(moov, headOf(moov, 0), moov.length);
  if (!kids.some((k) => k.type === "mvex"))
    throw new Mp4JoinError("not_fragmented", "the moov has no mvex");
  for (const k of kids) {
    if (k.type === "trak") {
      const tkhd = child(moov, k, "tkhd");
      const mdia = child(moov, k, "mdia");
      const mdhd = mdia ? child(moov, mdia, "mdhd") : undefined;
      const minf = mdia ? child(moov, mdia, "minf") : undefined;
      const stbl = minf ? child(moov, minf, "stbl") : undefined;
      const stsd = stbl ? child(moov, stbl, "stsd") : undefined;
      if (!tkhd || !mdhd || !stsd) throw new Mp4JoinError("unsupported_box", "trak");
      const trackId = dv.getUint32(tkhd.at + (moov[tkhd.at + 8] === 1 ? 28 : 20));
      const scale = dv.getUint32(mdhd.at + (moov[mdhd.at + 8] === 1 ? 28 : 20));
      if (!scale) throw new Mp4JoinError("unsupported_box", "mdhd");
      timescale.set(trackId, scale);
      const desc = createHash("sha256").update(moov.subarray(stsd.at, stsd.end)).digest("hex");
      sig.push(`${trackId}:${scale}:${desc}`);
    }
  }
  const mvex = kids.find((k) => k.type === "mvex");
  if (mvex)
    for (const t of children(moov, mvex.at + headOf(moov, mvex.at), mvex.end))
      if (t.type === "trex") defaultDuration.set(dv.getUint32(t.at + 12), dv.getUint32(t.at + 20));
  if (!timescale.size) throw new Mp4JoinError("not_fragmented", "the moov has no track");
  return { signature: sig.sort().join("|"), timescale, defaultDuration };
}

/** The first file's moov as it goes out: its fragment duration (mehd) set to unknown. */
function moovOut(moov: Uint8Array): Uint8Array {
  const out = moov.slice();
  const mvex = children(out, headOf(out, 0), out.length).find((k) => k.type === "mvex");
  const mehd = mvex ? child(out, mvex, "mehd") : undefined;
  if (mehd) {
    const dv = view(out);
    if (out[mehd.at + 8] === 1) dv.setBigUint64(mehd.at + 12, 0n);
    else dv.setUint32(mehd.at + 12, 0);
  }
  return out;
}

interface TrackTimeline {
  /** The first file's first decode time of the track. */
  firstBase: bigint;
  /** Where the joined timeline of the track has reached (its last sample's end). */
  end: bigint;
}

/** The decode-time shift of one track in the current file. */
type Shifts = Map<number, bigint>;

interface MoofContext {
  sequence: number;
  facts: MoovFacts;
  timelines: Map<number, TrackTimeline>;
  shifts: Shifts;
  /** How far the current file started after the first one, in ms. */
  sinceFirstMs: number;
}

function boxOf(type: string, payload: readonly Uint8Array[]): Uint8Array {
  let n = 8;
  for (const p of payload) n += p.length;
  const head = new Uint8Array(8);
  view(head).setUint32(0, n);
  for (let i = 0; i < 4; i++) head[4 + i] = type.charCodeAt(i);
  return concat([head, ...payload]);
}

function tfdtV1(time: bigint): Uint8Array {
  const b = new Uint8Array(12);
  b[0] = 1;
  view(b).setBigUint64(4, time);
  return boxOf("tfdt", [b]);
}

/** One moof rewritten for the joined file (sequence, decode times, data offsets). */
function rewriteMoof(moof: Uint8Array, ctx: MoofContext): Uint8Array {
  const dv = view(moof);
  const parts: Uint8Array[] = [];
  for (const k of children(moof, headOf(moof, 0), moof.length)) {
    if (k.type === "mfhd") {
      const m = moof.slice(k.at, k.end);
      view(m).setUint32(12, ctx.sequence);
      parts.push(m);
    } else if (k.type === "traf") parts.push(rewriteTraf(moof, dv, k, ctx));
    else parts.push(moof.subarray(k.at, k.end));
  }
  const out = boxOf(MOOF, parts);
  // The sample data follows the moof, and every data offset counts from the moof's start: move them by its growth.
  const delta = out.length - moof.length;
  if (delta !== 0) {
    const ov = view(out);
    for (const traf of children(out, 8, out.length).filter((c) => c.type === "traf"))
      for (const trun of children(out, traf.at + 8, traf.end).filter((c) => c.type === "trun")) {
        const moved = ov.getInt32(trun.at + 16) + delta;
        if (moved > 0x7fffffff) throw new Mp4JoinError("unsupported_box", "data offset");
        ov.setInt32(trun.at + 16, moved);
      }
  }
  return out;
}

function rewriteTraf(
  moof: Uint8Array,
  dv: DataView,
  traf: { at: number; end: number },
  ctx: MoofContext,
): Uint8Array {
  const kids = children(moof, traf.at + headOf(moof, traf.at), traf.end);
  const tfhd = kids.find((c) => c.type === "tfhd");
  const tfdt = kids.find((c) => c.type === "tfdt");
  if (!tfhd || !tfdt) throw new Mp4JoinError("unsupported_box", "traf without tfhd or tfdt");
  const flags = dv.getUint32(tfhd.at + 8) & 0xffffff;
  if (flags & 0x01) throw new Mp4JoinError("unsupported_box", "absolute base data offset");
  const trackId = dv.getUint32(tfhd.at + 12);
  let at = tfhd.at + 16;
  if (flags & 0x02) at += 4;
  const tfhdDuration = flags & 0x08 ? dv.getUint32(at) : null;
  const fallback = tfhdDuration ?? ctx.facts.defaultDuration.get(trackId) ?? 0;
  const base =
    moof[tfdt.at + 8] === 1 ? dv.getBigUint64(tfdt.at + 12) : BigInt(dv.getUint32(tfdt.at + 12));
  let duration = 0n;
  for (const trun of kids.filter((c) => c.type === "trun")) {
    const tf = dv.getUint32(trun.at + 8) & 0xffffff;
    if (!(tf & 0x01)) throw new Mp4JoinError("unsupported_box", "trun without a data offset");
    const count = dv.getUint32(trun.at + 12);
    let p = trun.at + 20;
    if (tf & 0x04) p += 4;
    const perSample = [0x100, 0x200, 0x400, 0x800].filter((f) => tf & f).length * 4;
    if (p + count * perSample > trun.end) throw new Mp4JoinError("truncated", "trun");
    if (tf & 0x100)
      for (let i = 0; i < count; i++) duration += BigInt(dv.getUint32(p + i * perSample));
    else duration += BigInt(count) * BigInt(fallback);
  }
  let shift = ctx.shifts.get(trackId);
  if (shift === undefined) {
    const line = ctx.timelines.get(trackId);
    if (!line) {
      // The first file: its own times are the joined file's.
      ctx.timelines.set(trackId, { firstBase: base, end: base });
      shift = 0n;
    } else {
      const scale = BigInt(ctx.facts.timescale.get(trackId) ?? 1000);
      const wall =
        line.firstBase + (BigInt(Math.max(0, Math.round(ctx.sinceFirstMs))) * scale) / 1000n;
      const start = wall > line.end ? wall : line.end;
      shift = start - base;
    }
    ctx.shifts.set(trackId, shift);
  }
  const moved = base + shift;
  if (moved < 0n) throw new Mp4JoinError("unsupported_box", "negative decode time");
  const line = ctx.timelines.get(trackId);
  if (line && moved + duration > line.end) line.end = moved + duration;
  const parts = kids.map((c) => (c === tfdt ? tfdtV1(moved) : moof.subarray(c.at, c.end)));
  return boxOf("traf", parts);
}

/**
 * Join the files in order. `bytes` is the joined file; `result()` (after `bytes` is read to its end) says how many
 * files went in and why it stopped early. A first file it cannot join throws `Mp4JoinError`.
 */
export function joinFragmentedMp4(pieces: readonly Mp4JoinPiece[]): {
  bytes: AsyncIterable<Uint8Array>;
  result: () => Mp4JoinResult;
} {
  const outcome: Mp4JoinResult = { joined: 0, stopped: null };
  async function* run(): AsyncGenerator<Uint8Array> {
    const first = pieces[0];
    if (!first) throw new Mp4JoinError("not_fragmented", "no file");
    const timelines = new Map<number, TrackTimeline>();
    let signature: string | null = null;
    let sequence = 0;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (!piece) break;
      const r = new Reader(await piece.open());
      let facts: MoovFacts | null = null;
      const shifts: Shifts = new Map();
      // A moof goes out only with its whole mdat, so a fault in a later file ends the join after its last whole
      // fragment.
      try {
        for (;;) {
          const next = await readHead(r);
          if (!next) break;
          const { head, bytes } = next;
          if (head.type === "ftyp") {
            const whole = await readWhole(r, head, bytes);
            if (i === 0) yield whole;
          } else if (head.type === MOOV) {
            const moov = await readWhole(r, head, bytes);
            facts = moovFacts(moov);
            if (i === 0) {
              signature = facts.signature;
              yield moovOut(moov);
            } else if (facts.signature !== signature) {
              outcome.stopped = "settings_changed";
              return;
            }
          } else if (head.type === MOOF) {
            if (!facts) throw new Mp4JoinError("not_fragmented", "a moof before the moov");
            const moof = await readWhole(r, head, bytes);
            const mdat = await readHead(r);
            if (!mdat || mdat.head.type !== MDAT)
              throw new Mp4JoinError("unsupported_box", "a moof not followed by its mdat");
            sequence += 1;
            const out = rewriteMoof(moof, {
              sequence,
              facts,
              timelines,
              shifts,
              sinceFirstMs: piece.startedAtMs - first.startedAtMs,
            });
            const data = await readWhole(r, mdat.head, mdat.bytes, MAX_FRAGMENT_BYTES);
            yield out;
            yield data;
          } else if (Number.isFinite(head.size)) await skip(r, head);
          else break;
        }
      } catch (e) {
        if (i === 0) throw e;
        outcome.stopped = "unreadable";
        return;
      }
      if (!facts) {
        if (i === 0) throw new Mp4JoinError("not_fragmented", "no moov");
        outcome.stopped = "unreadable";
        return;
      }
      outcome.joined = i + 1;
    }
  }
  return { bytes: run(), result: () => ({ ...outcome }) };
}
