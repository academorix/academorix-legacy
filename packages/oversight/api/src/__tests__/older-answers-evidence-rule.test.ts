import { describe, expect, it } from "vitest";

import { AUTHORITIES, ON_SITE, key, make } from "../testing/inspection-spine-test-kit";
import type { VisitChecklist } from "../index";

/*
 * Older visit answers and the evidence and reason rules (ACA-865, CTO ruling 26 Nov): an answer recorded
 * through the older call before the rules is never rewritten; the read marks it `recordedBeforeEvidenceRule`
 * and the close does not hold it to the rules. Its next edit or resubmit is held to them, like every new answer,
 * and the marker goes. Written against `OversightApi` and run for both sample authorities.
 */

const itemOf = (c: VisitChecklist, id: string) =>
  c.sections.flatMap((s) => s.items).find((i) => i.id === id)!;

/** What a stored answer is, as the read shows it. */
const kept = (c: VisitChecklist) =>
  c.sections
    .flatMap((s) => s.items)
    .filter((i) => i.answer !== null)
    .map((i) => ({ id: i.id, answer: i.answer, note: i.note, photos: i.photoList }));

describe.each(AUTHORITIES)("older answers and the evidence rule (%s)", (authorityId) => {
  it("marks an answer recorded before the rule, never rewrites it, and does not hold the close to it", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const first = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    const before = first.sections.flatMap((s) => s.items).filter((i) => i.answer !== null);
    expect(before.length).toBeGreaterThan(0);
    // The answers the inspector recorded through the older call are marked (one read from records is not stored).
    expect(before.some((i) => i.recordedBeforeEvidenceRule === true)).toBe(true);
    expect(itemOf(first, "emergency_drill").recordedBeforeEvidenceRule).toBe(true);
    expect(itemOf(first, "lead_met_on_site").recordedBeforeEvidenceRule).toBe(true);
    // An unanswered item carries no marker: there is nothing recorded to keep.
    expect(itemOf(first, "fence_no_gap").answer).toBeNull();
    expect(itemOf(first, "fence_no_gap").recordedBeforeEvidenceRule).toBeUndefined();
    const preview = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(preview.missing).toEqual([{ itemKey: "fence_no_gap", kind: "unanswered" }]);
    // Reading and previewing changed nothing that was stored.
    const again = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    expect(kept(again)).toEqual(kept(first));
  });

  it("holds an edit of an older answer to the reason rule, and the marker goes", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const edited = await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: "emergency_drill",
      answer: "not_seen",
      idempotencyKey: key(),
    });
    expect(itemOf(edited, "emergency_drill").recordedBeforeEvidenceRule).toBeUndefined();
    const held = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(held.missing).toContainEqual({ itemKey: "emergency_drill", kind: "reason_missing" });
    await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: "emergency_drill",
      answer: "not_seen",
      note: "The drill log was with the head coach, who was away today.",
      idempotencyKey: key(),
    });
    const met = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(met.missing.filter((m) => m.itemKey === "emergency_drill")).toEqual([]);
  });

  it("holds a new answer that is not met to its photo, and lets the close go once it has one", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: "fence_no_gap",
      answer: "not_met",
      idempotencyKey: key(),
    });
    await t.api.recordFinding({
      inspectionId: ON_SITE,
      itemId: "fence_no_gap",
      severity: "critical",
      what: "A gap under the fence.",
      idempotencyKey: key(),
    });
    const held = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(held.missing).toEqual([{ itemKey: "fence_no_gap", kind: "evidence_missing" }]);
    await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: "fence_no_gap",
      answer: "not_met",
      photos: ["fence-gap.jpg"],
      idempotencyKey: key(),
    });
    const ready = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(ready.missing).toEqual([]);
    expect(ready.canClose).toBe(true);
  });
});
