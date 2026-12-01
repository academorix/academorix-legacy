import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  encodeGif,
  frameTimes,
  lzwEncode,
  pickVideoType,
  sizedSvg,
  toWebSafe,
} from "../video-export";

/** Reference GIF LZW decoder (spec behaviour) to round-trip the encoder. */
function lzwDecode(data: Uint8Array, minCodeSize = 8): number[] {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = Array.from({ length: clear }, (_, i) => [i]);
    dict.push([], []);
    codeSize = minCodeSize + 1;
  };
  reset();
  const out: number[] = [];
  let pos = 0;
  const read = () => {
    let code = 0;
    for (let i = 0; i < codeSize; i++, pos++) code |= ((data[pos >> 3]! >> (pos & 7)) & 1) << i;
    return code;
  };
  let prev: number[] | null = null;
  for (;;) {
    const code = read();
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code]!;
    else if (prev) entry = [...prev, prev[0]!];
    else throw new Error("bad code");
    out.push(...entry);
    if (prev && dict.length < 4096) dict.push([...prev, entry[0]!]);
    if (dict.length === 1 << codeSize && codeSize < 12) codeSize++;
    prev = entry;
  }
  return out;
}

describe("lzwEncode", () => {
  it("round-trips flat and noisy data, including table resets past 4096 codes", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 216;
    const cases = [
      new Uint8Array([]),
      new Uint8Array([5]),
      new Uint8Array(5000).fill(12),
      Uint8Array.from({ length: 20000 }, rand),
    ];
    for (const input of cases) assert.deepEqual(lzwDecode(lzwEncode(input)), [...input]);
  });
});

describe("encodeGif", () => {
  it("writes a looping GIF89a with one image block per frame", () => {
    const frame = new Uint8Array(4 * 2).fill(1);
    const gif = encodeGif([frame, frame], 4, 2, 100);
    assert.equal(new TextDecoder().decode(gif.subarray(0, 6)), "GIF89a");
    assert.deepEqual([...gif.subarray(6, 10)], [4, 0, 2, 0]);
    assert.equal(gif[gif.length - 1], 0x3b);
    assert.equal([...gif].filter((b, i) => b === 0x21 && gif[i + 1] === 0xf9).length, 2);
  });
});

describe("toWebSafe", () => {
  it("maps RGBA to the 6×6×6 cube", () => {
    assert.deepEqual(
      [...toWebSafe(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0]))],
      [0, 215, 180],
    );
  });
});

describe("pickVideoType", () => {
  it("prefers MP4 and falls back to WebM, or null", () => {
    assert.deepEqual(
      pickVideoType(() => true),
      { type: "video/mp4;codecs=avc1", ext: "mp4" },
    );
    assert.deepEqual(
      pickVideoType((t) => t.startsWith("video/webm")),
      {
        type: "video/webm;codecs=vp9",
        ext: "webm",
      },
    );
    assert.equal(
      pickVideoType(() => false),
      null,
    );
  });
});

describe("frameTimes", () => {
  it("samples from 0 to the end inclusive; a still board is one frame", () => {
    assert.deepEqual(frameTimes(0, 10), [0]);
    assert.deepEqual(frameTimes(300, 10), [0, 100, 200, 300]);
    assert.equal(frameTimes(1050, 10).at(-1), 1050);
  });
});

describe("sizedSvg", () => {
  it("adds even pixel dimensions from the viewBox", () => {
    const r = sizedSvg('<svg viewBox="-2 -2 109 72"><rect/></svg>', 641);
    assert.equal(r.w, 641);
    assert.equal(r.h % 2, 0);
    assert.ok(r.markup.startsWith(`<svg width="641" height="${r.h}"`));
  });
});
