// Academorix file contract:
// Purpose: pins the consent gate of video jobs (V3): consented roster players are the only ones identified and the only shirt numbers read, everyone else stays an anonymous track; a shared number says nobody; a withdrawal narrows a snapshot and stops identification at load and on later jobs; a trial day is analysed only with a consented trialist; a consent read is recorded with milliseconds, never before the job's earlier read; a stored snapshot is read back strictly.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  CONSENT_SNAPSHOT_VERSION,
  consentReadTime,
  identifiableByNumber,
  keptShirtNumber,
  narrowConsentSnapshot,
  parseConsentSnapshot,
  rosterConsentSnapshot,
  TRIAL_ANALYSIS_NEEDS_CONSENT,
  trialAnalysisRefusal,
  trialConsentSnapshot,
} from "../functions/consent-snapshot.function";

const id = (n: number) => `ath_${String(n).padStart(26, "0")}`;
/** P0..P4 as a fixed tuple, so each one is a string (no non-null assertion). */
const P: [string, string, string, string, string] = [id(0), id(1), id(2), id(3), id(4)];
// Jerseys 1-5 for P0-P4, as in the test world; P2, P3 and P4 consented.
const roster = P.map((athleteId, i) => ({ athleteId, jersey: i + 1 }));
const consented = new Set([P[2], P[3], P[4]]);

describe("a match's snapshot", () => {
  it("identifies the consented roster only and reads only their shirt numbers", () => {
    const s = rosterConsentSnapshot(roster, consented);
    expect(s).toEqual({
      v: CONSENT_SNAPSHOT_VERSION,
      basis: "roster",
      identified: [P[2], P[3], P[4]],
      numbers: [3, 4, 5],
      anonymous: 2,
    });
    // Ids, numbers and a count only: never a name.
    expect(Object.keys(s).sort()).toEqual(["anonymous", "basis", "identified", "numbers", "v"]);
  });

  it("nobody consented: nothing identified and no number read at all", () => {
    const s = rosterConsentSnapshot(roster, new Set());
    expect(s.identified).toEqual([]);
    expect(s.numbers).toEqual([]);
    expect(s.anonymous).toBe(5);
  });

  it("a number worn by two roster athletes is never read, consented or not", () => {
    const shared = [...roster, { athleteId: id(9), jersey: 4 }];
    expect(rosterConsentSnapshot(shared, consented).numbers).toEqual([3, 5]);
    const both = new Set([...consented, id(9)]);
    expect(rosterConsentSnapshot(shared, both).numbers).toEqual([3, 5]);
  });

  it("an athlete without a jersey is identified (a coach may link them) but adds no number", () => {
    const s = rosterConsentSnapshot([{ athleteId: P[3], jersey: null }], new Set([P[3]]));
    expect(s).toMatchObject({ identified: [P[3]], numbers: [], anonymous: 0 });
  });
});

describe("a withdrawal", () => {
  it("narrows the snapshot at the worker's start: the athlete and their number leave", () => {
    const s = rosterConsentSnapshot(roster, consented);
    const now = narrowConsentSnapshot(s, new Set([P[2], P[4]]), roster);
    expect(now).toEqual({ ...s, identified: [P[2], P[4]], numbers: [3, 5], anonymous: 3 });
  });

  it("never widens it: a consent given after the job started adds nobody", () => {
    const s = rosterConsentSnapshot(roster, new Set([P[3]]));
    const now = narrowConsentSnapshot(s, new Set(P), roster);
    expect(now.identified).toEqual([P[3]]);
    expect(now.numbers).toEqual([4]);
  });

  it("stops identification at load: a number names only the still-consented", () => {
    const s = rosterConsentSnapshot(roster, consented);
    expect([...identifiableByNumber(s, roster, consented)]).toEqual([
      [3, P[2]],
      [4, P[3]],
      [5, P[4]],
    ]);
    const after = identifiableByNumber(s, roster, new Set([P[2], P[4]]));
    expect(after.has(4)).toBe(false);
    expect(keptShirtNumber(4, after)).toBeNull();
    expect(keptShirtNumber(3, after)).toBe(3);
  });

  it("and on a later job: its snapshot starts from the later consent", () => {
    const later = rosterConsentSnapshot(roster, new Set([P[2], P[4]]));
    expect(later.identified).not.toContain(P[3]);
    expect(later.numbers).not.toContain(4);
    // A consent given again counts for the job after it.
    expect(rosterConsentSnapshot(roster, consented).numbers).toContain(4);
  });
});

describe("at load", () => {
  it("a non-consented player's number, and a number off the roster, are not kept", () => {
    const by = identifiableByNumber(rosterConsentSnapshot(roster, consented), roster, consented);
    expect(keptShirtNumber(1, by)).toBeNull(); // P0, no consent
    expect(keptShirtNumber(14, by)).toBeNull(); // nobody on the roster
    expect(keptShirtNumber(null, by)).toBeNull();
  });

  it("no snapshot, or a trial's, identifies nobody (fail closed)", () => {
    expect(identifiableByNumber(null, roster, consented).size).toBe(0);
    const trial = trialConsentSnapshot([{ id: P[3], status: "invited", consentValid: true }]);
    expect(identifiableByNumber(trial, roster, consented).size).toBe(0);
  });

  it("a number the snapshot did not let the worker read names nobody, even if consented now", () => {
    const s = rosterConsentSnapshot(roster, new Set([P[3]]));
    expect([...identifiableByNumber(s, roster, consented).keys()]).toEqual([4]);
  });
});

describe("a trial day", () => {
  const tcd = (n: number) => `tcd_${String(n).padStart(26, "0")}`;

  it("is analysed only with a live consented trialist; the rest are a count", () => {
    const s = trialConsentSnapshot([
      { id: tcd(1), status: "invited", consentValid: true },
      { id: tcd(2), status: "invited", consentValid: false },
      { id: tcd(3), status: "cancelled", consentValid: true },
    ]);
    expect(s).toEqual({
      v: CONSENT_SNAPSHOT_VERSION,
      basis: "trialists",
      identified: [tcd(1)],
      numbers: [],
      anonymous: 1,
    });
    expect(trialAnalysisRefusal(s)).toBeNull();
  });

  it("with no consented trialist (or only a cancelled one) nothing is analysed", () => {
    const none = trialConsentSnapshot([
      { id: tcd(2), status: "invited", consentValid: false },
      { id: tcd(3), status: "cancelled", consentValid: true },
    ]);
    expect(trialAnalysisRefusal(none)).toBe(TRIAL_ANALYSIS_NEEDS_CONSENT);
    expect(trialAnalysisRefusal(trialConsentSnapshot([]))).toBe(TRIAL_ANALYSIS_NEEDS_CONSENT);
    // A roster snapshot is never a trial's permission.
    expect(trialAnalysisRefusal(rosterConsentSnapshot(roster, consented))).toBe(
      TRIAL_ANALYSIS_NEEDS_CONSENT,
    );
  });
});

describe("a stored snapshot", () => {
  it("round-trips", () => {
    const s = rosterConsentSnapshot(roster, consented);
    expect(parseConsentSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it("anything but exactly its fields, of their types, is null", () => {
    const s = rosterConsentSnapshot(roster, consented);
    const bad: unknown[] = [
      null,
      "x",
      [],
      {},
      { ...s, v: 2 },
      { ...s, basis: "family" },
      { ...s, identified: ["Rana Trial"] },
      { ...s, numbers: [3.5] },
      { ...s, numbers: [100] },
      { ...s, numbers: [3, 3] },
      { ...s, anonymous: -1 },
      { ...s, name: "P3" },
      { ...trialConsentSnapshot([]), numbers: [4] },
    ];
    for (const b of bad) expect(parseConsentSnapshot(b)).toBeNull();
  });
});

describe("when a consent read is recorded", () => {
  // The 22c-fix failure: the creation read at ...824.267, the worker-start re-read at ...824.000.
  const created = new Date(1795960824267);

  it("keeps the milliseconds of the read: never truncated to the second", () => {
    expect(consentReadTime(null, 1795960824531).getTime()).toBe(1795960824531);
    expect(consentReadTime(created, 1795960825001).getTime()).toBe(1795960825001);
  });

  it("a re-read in the same second as the creation read is never recorded before it", () => {
    const reread = consentReadTime(created, 1795960824300);
    expect(reread.getTime()).toBe(1795960824300);
    expect(reread.getTime()).toBeGreaterThanOrEqual(created.getTime());
    // The old whole-second stamp of that re-read would have sat 267 ms before the creation read.
    expect(Math.floor(1795960824300 / 1000) * 1000).toBeLessThan(created.getTime());
  });

  it("a clock a few milliseconds behind the earlier read's still records the re-read after it", () => {
    expect(consentReadTime(created, 1795960824260).getTime()).toBe(created.getTime());
  });

  it("is a new Date: the job's earlier stamp is never shared or changed", () => {
    const previous = new Date(created.getTime());
    const out = consentReadTime(previous, 1795960824100);
    expect(out).not.toBe(previous);
    expect(previous.getTime()).toBe(created.getTime());
  });

  it("an earlier stamp that is not a real time is ignored; a clock that is not one reads Date.now", () => {
    expect(consentReadTime(new Date(Number.NaN), 1795960824300).getTime()).toBe(1795960824300);
    expect(consentReadTime(undefined, 1795960824300).getTime()).toBe(1795960824300);
    const before = Date.now();
    const t = consentReadTime(null, Number.NaN).getTime();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(Date.now());
    expect(consentReadTime(created, Number.POSITIVE_INFINITY).getTime()).toBeGreaterThanOrEqual(
      created.getTime(),
    );
  });
});
