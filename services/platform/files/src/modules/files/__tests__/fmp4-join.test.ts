// Academorix file contract:
// Purpose: proves the session recording join: one ftyp and moov, every file's fragments in order, sequence numbers counted on, decode times on one timeline with real gaps kept, data offsets still pointing at their samples, file-only indexes left out, and a join that stops at a file whose picture settings changed or that breaks off.
// Boundary: made-up boxes in memory (no video, no storage, no Encore runtime); plain vitest runs it.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

import { describe, expect, it } from "vitest";

import { cat, file, fragment, fragments, ftyp, kid, moov, tops } from "../actions/fmp4-fixture";
import { joinFragmentedMp4, Mp4JoinError, type Mp4JoinPiece } from "../actions/fmp4-join";

const T0 = Date.parse("2026-11-30T17:00:00Z");

/** Streams the bytes in small, uneven chunks (as storage hands them out). */
function piece(bytes: Uint8Array, startedAtMs: number, chunk = 7): Mp4JoinPiece {
  return {
    startedAtMs,
    open: async () =>
      (async function* () {
        for (let i = 0; i < bytes.length; i += chunk) yield bytes.subarray(i, i + chunk);
      })(),
  };
}

async function collect(pieces: Mp4JoinPiece[]) {
  const join = joinFragmentedMp4(pieces);
  const parts: Uint8Array[] = [];
  for await (const p of join.bytes) parts.push(p);
  return { out: cat(parts), result: join.result() };
}

describe("joinFragmentedMp4", () => {
  it("joins the files into one: one ftyp and moov, every fragment in order, no file-only index", async () => {
    const { out, result } = await collect([
      piece(file("a"), T0),
      piece(file("b"), T0 + 15 * 60_000),
    ]);
    expect(result).toEqual({ joined: 2, stopped: null });
    expect(tops(out).map((t) => t.type)).toEqual([
      "ftyp",
      "moov",
      "moof",
      "mdat",
      "moof",
      "mdat",
      "moof",
      "mdat",
      "moof",
      "mdat",
    ]);
    const f = fragments(out);
    expect(f.map((x) => x.seq)).toEqual([1, 2, 3, 4]);
    expect(f.map((x) => x.data)).toEqual(["a-frag-1", "a-frag-2", "b-frag-1", "b-frag-2"]);
    expect(f.every((x) => x.offsetOk && x.tfdtVersion === 1)).toBe(true);
  });

  it("keeps a real gap between two files and never goes back in time", async () => {
    const later = await collect([piece(file("a"), T0), piece(file("b"), T0 + 60_000)]);
    expect(fragments(later.out).map((x) => x.tfdt)).toEqual([0n, 120n, 60_000n, 60_120n]);
    // A file that says it started before the first one ended follows it.
    const early = await collect([piece(file("a"), T0), piece(file("b"), T0 + 100)]);
    expect(fragments(early.out).map((x) => x.tfdt)).toEqual([0n, 120n, 240n, 360n]);
  });

  it("sets the moov's fragment duration to unknown so players don't stop after the first file", async () => {
    const { out } = await collect([piece(file("a"), T0), piece(file("b"), T0 + 60_000)]);
    const moovBox = tops(out).find((t) => t.type === "moov");
    if (!moovBox) throw new Error("no moov");
    const mehd = kid(out, kid(out, moovBox, "mvex"), "mehd");
    expect(new DataView(out.buffer, out.byteOffset).getUint32(mehd.at + 12)).toBe(0);
  });

  it("reads 64-bit decode times too", async () => {
    const { out, result } = await collect([
      piece(file("a", { tfdtV1: true }), T0),
      piece(file("b", { tfdtV1: true }), T0 + 60_000),
    ]);
    expect(result.joined).toBe(2);
    expect(fragments(out).map((x) => x.tfdt)).toEqual([0n, 120n, 60_000n, 60_120n]);
  });

  it("stops at a file whose picture settings changed: the match video is the files before it", async () => {
    const { out, result } = await collect([
      piece(file("a"), T0),
      piece(file("b"), T0 + 15 * 60_000),
      piece(file("c", { codec: "settings-b" }), T0 + 30 * 60_000),
    ]);
    expect(result).toEqual({ joined: 2, stopped: "settings_changed" });
    expect(fragments(out).map((x) => x.data)).toEqual([
      "a-frag-1",
      "a-frag-2",
      "b-frag-1",
      "b-frag-2",
    ]);
  });

  it("ends after the last whole fragment when a later file breaks off", async () => {
    const broken = file("b");
    const { out, result } = await collect([
      piece(file("a"), T0),
      piece(broken.subarray(0, broken.length - 40), T0 + 15 * 60_000),
    ]);
    expect(result.stopped).toBe("unreadable");
    const f = fragments(out);
    expect(f.map((x) => x.data)).toEqual(["a-frag-1", "a-frag-2", "b-frag-1"]);
    expect(f.every((x) => x.offsetOk)).toBe(true);
  });

  it("refuses a first file it can't join safely", async () => {
    await expect(collect([piece(cat([ftyp(), moov({ mvex: false })]), T0)])).rejects.toBeInstanceOf(
      Mp4JoinError,
    );
    const absolute = cat([ftyp(), moov(), fragment(1, 0, "x-frag-1", { baseOffset: true })]);
    await expect(collect([piece(absolute, T0)])).rejects.toBeInstanceOf(Mp4JoinError);
    await expect(collect([])).rejects.toBeInstanceOf(Mp4JoinError);
  });

  it("passes one file through whole", async () => {
    const { out, result } = await collect([piece(file("a"), T0, 1024)]);
    expect(result).toEqual({ joined: 1, stopped: null });
    expect(fragments(out).map((x) => [x.seq, x.tfdt, x.data])).toEqual([
      [1, 0n, "a-frag-1"],
      [2, 120n, "a-frag-2"],
    ]);
  });
});
