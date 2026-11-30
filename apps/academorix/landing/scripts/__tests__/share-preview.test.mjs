/**
 * Backlog 11.21: `/s/<token>` is the only link whose preview carries personal text. Its title and
 * description come from the public snapshot's name, headline and detail only — never the
 * academy, the date or anything else — and an unknown / expired / revoked link previews the
 * generic "unavailable" card. The page itself is `noindex` (share-meta.test.mjs, og-coverage).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { sharePreviewText } = await import("../../src/functions/share/preview.function.ts");
const { SHARE_LABELS } = await import("../../src/functions/share/labels.function.ts");

const minor = {
  kind: "award",
  locale: "en",
  displayName: "Omar K.",
  sportKey: "football",
  sportName: "Football",
  headline: "Player of the Month",
  detail: "Gold · September 2026",
  academyName: "Private Academy Name",
  achievedOn: "2026-09-12",
  accent: "volt",
  expiresAt: "2026-12-12",
};

test("a live share previews the public name, headline and detail only", () => {
  const p = sharePreviewText(minor, SHARE_LABELS.en);
  assert.equal(p.title, "Omar K. · Player of the Month");
  assert.equal(
    p.description,
    "Player of the Month — Gold · September 2026 — shared from the Academorix app.",
  );
  const text = `${p.title} ${p.description}`;
  assert.equal(text.includes("Private Academy Name"), false);
  assert.equal(text.includes("2026-09-12"), false);
});

test("a team share (no name) and no detail still read cleanly", () => {
  const p = sharePreviewText(
    { displayName: null, headline: "Won 3–1", detail: null },
    SHARE_LABELS.en,
  );
  assert.equal(p.title, "Won 3–1");
  assert.equal(p.description, "Won 3–1 — shared from the Academorix app.");
});

test("an unknown, expired or revoked link previews the generic card in every locale", () => {
  for (const labels of Object.values(SHARE_LABELS)) {
    const p = sharePreviewText(null, labels);
    assert.deepEqual(p, { title: labels.unavailableTitle, description: labels.unavailableBody });
  }
});

test("the share page takes its language from the address, and an unknown link reads as 'expired'", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(
    new URL("../../src/components/share/share-route.tsx", import.meta.url),
    "utf8",
  );
  // `/ar/s/<token>` draws Arabic words and metadata, not the fallback language.
  assert.match(route, /const \{ token, locale: raw \} = await params/);
  assert.equal((route.match(/localeOf\(raw\)/g) ?? []).length, 2, "page and metadata");
  // No snapshot (unknown, expired, revoked): one h1 with the expired words, the same ways on.
  assert.match(route, /labels\.unavailableTitle/);
  assert.match(route, /labels\.unavailableBody/);
  assert.equal((route.match(/<Title as="h1"/g) ?? []).length, 1);
});
