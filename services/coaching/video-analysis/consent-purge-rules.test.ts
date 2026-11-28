// Academorix file contract:
// Purpose: pins the pure rules of the consent-withdrawal purge (ACA-2506): which match jobs' records say a withdrawn athlete can be in their footage (consent snapshot or squad at submit, read loosely so a damaged record still counts), the 31-day look-back, and the audit entry (the athlete's id, the kind and four counts; never a key or a name).
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B)

import { describe, expect, it } from "vitest";

import {
  CONSENT_PURGE_ACTION,
  consentPurgeAudit,
  jobRecordsShow,
  WITHDRAWAL_LOOKBACK_MS,
} from "./consent-purge-rules";

const P3 = "ath_0000000000p3";
const P4 = "ath_0000000000p4";

describe("which match jobs can show a withdrawn athlete", () => {
  it("the consent snapshot or the squad recorded at submit names them", () => {
    const snap = { v: 1, basis: "roster", identified: [P3], numbers: [4], anonymous: 2 };
    expect(jobRecordsShow({ consentRecord: snap, rosterSnapshot: null }, P3)).toBe(true);
    expect(jobRecordsShow({ consentRecord: snap, rosterSnapshot: null }, P4)).toBe(false);
    const squad = [
      { athleteId: P4, jersey: 5 },
      { athleteId: P3, jersey: null },
    ];
    expect(jobRecordsShow({ consentRecord: null, rosterSnapshot: squad }, P3)).toBe(true);
  });

  it("a damaged record that still lists them counts (the purge errs towards removing)", () => {
    expect(jobRecordsShow({ consentRecord: { identified: [P3, 7] } }, P3)).toBe(true);
    expect(jobRecordsShow({ rosterSnapshot: [null, "x", { athleteId: P3 }] }, P3)).toBe(true);
  });

  it("nothing recorded, another athlete, or an empty id: not shown", () => {
    expect(jobRecordsShow({}, P3)).toBe(false);
    expect(jobRecordsShow({ consentRecord: [P3], rosterSnapshot: { athleteId: P3 } }, P3)).toBe(
      false,
    );
    expect(jobRecordsShow({ rosterSnapshot: [{ athleteId: P4 }] }, P3)).toBe(false);
    expect(jobRecordsShow({ consentRecord: { identified: [""] } }, "")).toBe(false);
  });

  it("looks back over the raw video's 30 days and one more", () => {
    expect(WITHDRAWAL_LOOKBACK_MS).toBe(31 * 86_400_000);
  });
});

describe("the purge's audit entry", () => {
  it("names the athlete and the consent kind, counts what went, and is keyed per withdrawal", () => {
    const at = "2026-11-28T10:00:00.000Z";
    const a = consentPurgeAudit(
      "tnt_0000000000aa",
      { athleteId: P3, kind: "video_analysis", occurredAt: at },
      {
        matchIds: ["vmt_0000000001", "vmt_0000000002"],
        jobsCancelled: 1,
        blursRemoved: 2,
        outputsRemoved: 3,
      },
    );
    expect(a).toEqual({
      action: CONSENT_PURGE_ACTION,
      scopePath: "",
      target: { type: "video_match", id: P3, label: "video_analysis", athleteId: P3 },
      changes: [
        { field: "matches", after: 2, class: "internal" },
        { field: "jobsCancelled", after: 1, class: "internal" },
        { field: "blursRemoved", after: 2, class: "internal" },
        { field: "outputsRemoved", after: 3, class: "internal" },
      ],
      dedupeKey: `video-consent-purge:tnt_0000000000aa:${P3}:${at}`,
    });
    // Counts only: the match ids themselves never go into the entry.
    expect(JSON.stringify(a)).not.toContain("vmt_");
  });
});
