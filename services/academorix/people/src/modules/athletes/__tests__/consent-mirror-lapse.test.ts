/**
 * ACA-2630 (R4 grace end, ACA-2584): pure tests for how people's consent mirror keeps a lapse.
 *
 * The facts sweep turns a mirrored yes off once its grace ends (`athlete_consents_lapse`). The
 * hand-over mirrors safety's resolved answer directly, and safety also announces the same answer on
 * `consent-changed`; that twin can be delivered after the lapse. It carries the key the row already
 * holds and the grace end it had, so it must never turn the lapsed row back on. Only a later read or
 * a later decision can. No Encore: the rule is `announcementReplaces`, transcribed in
 * `mirrorDecision`'s upsert (that SQL is exercised by consent-ruling.test.ts R4 under encore test).
 */
import { describe, expect, it } from "vitest";

import {
  announcementReplaces,
  mirrorGranted,
  storedAnswer,
  type MirroredDecision,
  type StoredMirrorRow,
} from "../actions/consent-mirror";

const DAY = 86_400_000;
const handOver = new Date("2026-11-30T16:52:45.542Z");
const graceEnd = new Date(handOver.getTime() + 30 * DAY);
const legacyTick = "2026-03-01T00:00:00.000Z";

/** The hand-over's resolved transport answer: an unattributed legacy yes in its 30-day grace. */
const transport = (over: Partial<MirroredDecision> = {}): MirroredDecision => ({
  granted: true,
  inForceUntil: graceEnd.toISOString(),
  basis: "paper_legacy",
  decidedAt: legacyTick,
  decisionsThrough: legacyTick,
  resolvedAt: handOver.toISOString(),
  byUser: null,
  unattributed: true,
  pendingPaper: false,
  ...over,
});

/** The row as `mirrorDecision` stores a decision (its stored answer at `now`). */
const rowOf = (d: MirroredDecision, now: Date): StoredMirrorRow => {
  const s = storedAnswer(d, now);
  return {
    granted: s.granted,
    inForceUntil: s.inForceUntil === null ? null : new Date(s.inForceUntil),
    basis: d.basis,
    decidedAt: new Date(d.decidedAt),
    decisionsThrough: new Date(d.decisionsThrough),
    resolvedAt: new Date(d.resolvedAt),
    unattributed: d.unattributed,
    pendingPaper: d.pendingPaper,
  };
};

/** What `athlete_consents_lapse` leaves: off, no end, the key and everything else kept. */
const lapsed = (r: StoredMirrorRow): StoredMirrorRow => ({
  ...r,
  granted: false,
  inForceUntil: null,
});

describe("the grace end (storedAnswer, mirrorGranted)", () => {
  it("counts until the grace end, and not at or after it", () => {
    const d = transport();
    expect(storedAnswer(d, new Date(graceEnd.getTime() - 1))).toEqual({
      granted: true,
      inForceUntil: graceEnd.toISOString(),
    });
    expect(storedAnswer(d, graceEnd)).toEqual({ granted: false, inForceUntil: null });
    expect(storedAnswer(d, new Date(graceEnd.getTime() + DAY))).toEqual({
      granted: false,
      inForceUntil: null,
    });
    const row = { granted: true, inForceUntil: graceEnd };
    expect(mirrorGranted(row, new Date(graceEnd.getTime() - 1))).toBe(true);
    expect(mirrorGranted(row, graceEnd)).toBe(false);
  });

  it("a yes with no end (emergency treatment) never lapses on its own", () => {
    const d = transport({ inForceUntil: null });
    expect(storedAnswer(d, new Date(graceEnd.getTime() + 400 * DAY))).toEqual({
      granted: true,
      inForceUntil: null,
    });
    expect(mirrorGranted({ granted: true, inForceUntil: null }, new Date(9e15))).toBe(true);
  });
});

describe("a lapse stays (announcementReplaces, ACA-2630)", () => {
  const inGrace = new Date(handOver.getTime() + 1000);

  it("the hand-over's own consent-changed twin, delivered after the sweep lapsed the row, writes nothing", () => {
    const handedOver = rowOf(transport(), inGrace);
    expect(handedOver).toMatchObject({ granted: true, unattributed: true });
    // The twin carries the same key and the same grace end, still ahead on this clock.
    expect(announcementReplaces(lapsed(handedOver), transport(), inGrace)).toBe(false);
    // Redelivered again, much later: still nothing.
    expect(
      announcementReplaces(lapsed(handedOver), transport(), new Date(graceEnd.getTime() + DAY)),
    ).toBe(false);
  });

  it("the twin read before the lapse is the identical answer: nothing to write", () => {
    const handedOver = rowOf(transport(), inGrace);
    expect(announcementReplaces(handedOver, transport(), inGrace)).toBe(false);
  });

  it("an announcement in the old format (keyed by its decision time) can't re-grant a lapse either", () => {
    const old = transport({ decisionsThrough: legacyTick, resolvedAt: legacyTick });
    const r = lapsed(rowOf(old, inGrace));
    expect(announcementReplaces(r, old, inGrace)).toBe(false);
  });

  it("the same key may still make the answer stricter (a yes stored, a no announced)", () => {
    const handedOver = rowOf(transport(), inGrace);
    // Read on a clock already past the grace end: stored as a no, which wins.
    expect(announcementReplaces(handedOver, transport(), graceEnd)).toBe(true);
    expect(announcementReplaces(handedOver, transport({ granted: false }), inGrace)).toBe(true);
  });

  it("a later read (a re-announcement) or a later decision (the guardian's confirmation) turns it back on", () => {
    const r = lapsed(rowOf(transport(), inGrace));
    const later = new Date(handOver.getTime() + 5 * DAY).toISOString();
    expect(
      announcementReplaces(r, transport({ resolvedAt: later, inForceUntil: null }), inGrace),
    ).toBe(true);
    const confirmed = "2026-12-01T09:00:00.000Z";
    expect(
      announcementReplaces(
        r,
        transport({
          basis: "person",
          decidedAt: confirmed,
          decisionsThrough: confirmed,
          resolvedAt: confirmed,
          inForceUntil: null,
          unattributed: false,
          byUser: "usr_mona",
        }),
        new Date(confirmed),
      ),
    ).toBe(true);
  });

  it("an older read never overwrites a newer one, whatever it says", () => {
    const newer = rowOf(
      transport({ resolvedAt: new Date(handOver.getTime() + DAY).toISOString(), granted: false }),
      inGrace,
    );
    expect(announcementReplaces(newer, transport(), inGrace)).toBe(false);
  });

  it("no row yet: written", () => {
    expect(announcementReplaces(null, transport(), inGrace)).toBe(true);
  });
});
