import assert from "node:assert/strict";
import test from "node:test";

import { CAST_HEADS, characterHeads } from "../../src/components/land/kit/live-shot-heads.ts";

const old = (src, extra = "") =>
  `<img ${extra}class="av s28" src="${src}" alt="" loading="lazy" decoding="async">`;

test("an old drawn head becomes a character head, the same one for the same picture", () => {
  const a = "/shots/_blob/703b4b3d3e7e576766e5ca6f3cbf6da7.svg";
  const out = characterHeads(`${old(a)}<b>x</b>${old(a)}`);
  const srcs = [...out.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(srcs.length, 2);
  assert.equal(srcs[0], srcs[1]);
  assert.ok(CAST_HEADS.some((id) => srcs[0] === `/cast/${id}.webp`));
});

test("the other attributes stay and a data-URI head is swapped too", () => {
  const out = characterHeads(
    old("data:image/svg+xml;utf8,%3Csvg%20xmlns", 'style="border-radius: var(--radius-full)" '),
  );
  assert.match(
    out,
    /^<img style="border-radius: var\(--radius-full\)" class="av s28" src="\/cast\/char-[a-z]+\.webp" alt=""/,
  );
});

test("photographs and other images are never touched", () => {
  const photo = old("/photos/img-034.webp");
  const logo = `<img class="logo" src="/shots/_blob/abc.svg" alt="">`;
  assert.equal(characterHeads(photo + logo), photo + logo);
});

test("different pictures spread over the eight characters", () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const out = characterHeads(old(`/shots/_blob/${i.toString(16).padStart(8, "0")}.svg`));
    seen.add(out.match(/\/cast\/(char-[a-z]+)\.webp/)[1]);
  }
  assert.ok(seen.size >= 6);
});
