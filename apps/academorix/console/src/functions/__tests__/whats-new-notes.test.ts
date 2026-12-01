import assert from "node:assert/strict";
import { test } from "node:test";

import { readWhatsNewNotes, type WhatsNewEntry } from "../whats-new-notes.function.ts";

const BUILT_IN: readonly WhatsNewEntry[] = [
  { key: "a", title: "Built-in A", body: "Body A", href: null },
  { key: "b", title: "Built-in B", body: "Body B", href: null },
];

const note = (id: string, publishedAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  summary: `Summary ${id}`,
  publishedAt,
  href: null,
  ...extra,
});

test("the read failed, is pending or answered nothing: the built-in list", () => {
  assert.equal(readWhatsNewNotes(BUILT_IN), BUILT_IN);
  assert.equal(readWhatsNewNotes(BUILT_IN, undefined), BUILT_IN);
  assert.equal(readWhatsNewNotes(BUILT_IN, null), BUILT_IN);
  assert.equal(readWhatsNewNotes(BUILT_IN, { notes: [] }), BUILT_IN);
  assert.equal(readWhatsNewNotes(BUILT_IN, { items: [note("x", "2026-11-30")] }), BUILT_IN);
  assert.equal(readWhatsNewNotes(BUILT_IN, "error"), BUILT_IN);
});

test("every served note malformed: the built-in list", () => {
  const out = readWhatsNewNotes(BUILT_IN, {
    notes: [
      note("bad-date", "30 Nov"),
      note("no-title", "2026-11-30", { title: " " }),
      { id: 3, title: "T", summary: "S", publishedAt: "2026-11-30" },
      null,
    ],
  });
  assert.equal(out, BUILT_IN);
});

test("the Studio's notes, newest first, once each, capped, https links only", () => {
  const out = readWhatsNewNotes(
    BUILT_IN,
    {
      notes: [
        note("old", "2026-10-01"),
        note("new", "2026-11-30", { href: "https://academorix.com/changelog" }),
        note("new", "2026-11-29"),
        note("mid", "2026-11-15"),
      ],
    },
    2,
  );
  assert.deepEqual(
    out.map((e) => e.key),
    ["studio:new", "studio:mid"],
  );
  assert.deepEqual(out[0], {
    key: "studio:new",
    title: "Title new",
    body: "Summary new",
    href: "https://academorix.com/changelog",
  });
  const insecure = readWhatsNewNotes(BUILT_IN, {
    notes: [note("old", "2026-10-01", { href: "http://insecure.test" })],
  });
  assert.equal(insecure[0]?.href, null);
});
