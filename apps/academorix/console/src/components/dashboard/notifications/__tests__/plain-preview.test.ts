// Academorix file contract:
// Purpose: pins the plain one-line preview of a notification body (no raw markdown in Needs you or Activity).
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { plainPreview } from "../plain-preview.ts";

describe("plainPreview", () => {
  it("drops the marks of an Assistant brief and reads its lines as one row", () => {
    const brief =
      "**Pre-session brief — 27 November 2026**\n• Today: U12 Lions at 16:00, Pitch 2\n• Watch: *two* returning from injury";
    const out = plainPreview(brief);
    assert.equal(
      out,
      "Pre-session brief — 27 November 2026 · Today: U12 Lions at 16:00, Pitch 2 · Watch: two returning from injury",
    );
    assert.doesNotMatch(out, /\*|•/);
  });

  it("handles headings, numbered lists, links, code and a cut-off bold mark", () => {
    assert.equal(
      plainPreview("## Plan\n1. Warm up\n2) See [the board](https://x.test/b)\n`drill` **Fini…"),
      "Plan · Warm up · See the board · drill Fini…",
    );
  });

  it("turns an inline bullet into the row separator", () => {
    assert.equal(plainPreview("Schedule • Today: rest"), "Schedule · Today: rest");
  });

  it("leaves plain text, Arabic and Russian as they are", () => {
    assert.equal(
      plainPreview("Your invoice INV-2026-0042 is due."),
      "Your invoice INV-2026-0042 is due.",
    );
    assert.equal(plainPreview("**موجز اليوم**\n- تدريب الساعة 4"), "موجز اليوم · تدريب الساعة 4");
    assert.equal(plainPreview("Сводка: 3 × 4 = 12, a*b"), "Сводка: 3 × 4 = 12, a*b");
  });

  it("gives an empty string for an empty or marks-only body", () => {
    assert.equal(plainPreview(""), "");
    assert.equal(plainPreview("\n\n•\n"), "");
  });
});
