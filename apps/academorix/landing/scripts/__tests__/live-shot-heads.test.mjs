import assert from "node:assert/strict";
import test from "node:test";

import {
  CAST_HEADS,
  GUARDIAN_HEAD,
  STAFF_PHOTOS,
  characterHeads,
} from "../../src/components/land/kit/live-shot-heads.ts";

const old = (src, extra = "", alt = "") =>
  `<img ${extra}class="av s28" src="${src}" alt="${alt}" loading="lazy" decoding="async">`;
const srcs = (html) => [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
const row = (src, name, role = "") =>
  `<div class="row">${old(src)}<span class="grow"><b>${name}</b><small>${role}</small></span></div>`;

test("an old drawn head with no name becomes a character head, the same one for the same picture", () => {
  const a = "/shots/_blob/703b4b3d3e7e576766e5ca6f3cbf6da7.svg";
  const out = characterHeads(`${old(a)}${old(a)}`);
  const [one, two] = srcs(out);
  assert.equal(srcs(out).length, 2);
  assert.equal(one, two);
  assert.ok(CAST_HEADS.some((id) => one === `/cast/${id}.webp`));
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

test("photographs with no staff name and other images are never touched", () => {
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

test("a cast athlete wears their own character, whatever head the shot was captured with (ACA-2814)", () => {
  // The football register: one old head for four girls used to give them all the same boy.
  const same = "/shots/_blob/e66e49661731b9c9ef2767a8943dd1c0.svg";
  const out = characterHeads(
    ["Maya H.", "Layla H.", "Hana S.", "Lina R."].map((n) => row(same, n, "Midfield")).join(""),
  );
  assert.deepEqual(srcs(out), [
    "/cast/char-maya.webp",
    "/cast/char-layla.webp",
    "/cast/char-hana.webp",
    "/cast/char-lina.webp",
  ]);
  // The name in the alt counts too.
  assert.deepEqual(srcs(characterHeads(old(same, "", "Noura Saleh"))), ["/cast/char-noura.webp"]);
});

test("one name is one face in every row and every shot", () => {
  const a = characterHeads(row("/shots/_blob/aaaa.svg", "Omar K."));
  const b = characterHeads(row("/shots/_blob/bbbb.svg", "Omar K."));
  assert.equal(srcs(a)[0], srcs(b)[0]);
});

test("a guardian never wears a child's character", () => {
  const out = characterHeads(
    row("/shots/_blob/2cce5e88d9ddaa6c1d842e649803dad8.svg", "Fatima A.", "Guardian · 2 children"),
  );
  assert.deepEqual(srcs(out), [GUARDIAN_HEAD]);
});

test("a staff member wears their own official photo wherever the shot names them", () => {
  // The medical toast was captured with the head coach's photo beside the doctor's name.
  const toast = `<div class="toast">${old("/photos/img-038.webp")}<span><b>Leila Farouk</b> opened it</span></div>`;
  assert.deepEqual(srcs(characterHeads(toast)), [STAFF_PHOTOS["Leila Farouk"]]);
  const titled = old("/photos/img-036.webp", "", "Dr Leila Farouk");
  assert.deepEqual(srcs(characterHeads(titled)), [STAFF_PHOTOS["Leila Farouk"]]);
  // A photo already right, or a name with no official photo, stays as it is.
  const right = old("/photos/img-038.webp", "", "Omar Haddad, official photo");
  assert.equal(characterHeads(right), right);
  const other = `${old("/photos/img-066.webp")}<b>Maya</b>`;
  assert.equal(characterHeads(other), other);
});
