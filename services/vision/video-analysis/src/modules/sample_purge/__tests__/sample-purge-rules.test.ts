import { describe, expect, it } from "vitest";

import {
  AUDIT_IDS_MAX,
  auditIds,
  purgeMode,
  sampleSkillKeys,
  sampleVideoKeys,
  type PurgeAttemptFacts,
  type PurgeMatchFacts,
} from "../functions/sample-purge-rules.function";

/*
 * What the sample-results purge may touch (sample-purge-rules.ts), pure: only keys a sample
 * result wrote, never a real result's, a key both share is left alone, and production deletes only
 * with the owner-confirmed flag.
 */

const sat = new Date("2026-11-21T09:00:00Z");
const sun = new Date("2026-11-22T09:00:00Z");

const match = (over: Partial<PurgeMatchFacts>): PurgeMatchFacts => ({
  id: "vmt_a",
  status: "approved",
  startsAt: sat,
  sample: true,
  athleteIds: ["ath_1", "ath_2"],
  ...over,
});

const attempt = (over: Partial<PurgeAttemptFacts>): PurgeAttemptFacts => ({
  id: "ska_a",
  athleteId: "ath_1",
  kind: "keepups",
  createdAt: sat,
  sample: true,
  ...over,
});

describe("sampleVideoKeys", () => {
  it("an approved sample match: its linked athletes at its kick-off", () => {
    const r = sampleVideoKeys([match({})]);
    expect(r.keys).toEqual([
      { athleteId: "ath_1", measuredAt: sat.toISOString() },
      { athleteId: "ath_2", measuredAt: sat.toISOString() },
    ]);
    expect(r).toMatchObject({
      approvedSampleMatchIds: ["vmt_a"],
      sampleMatchIds: ["vmt_a"],
      ambiguous: 0,
    });
  });

  it("a real match's keys are never touched", () => {
    const r = sampleVideoKeys([match({ id: "vmt_real", sample: false, startsAt: sun })]);
    expect(r.keys).toEqual([]);
    expect(r.sampleMatchIds).toEqual([]);
  });

  it("a sample match not yet approved sent nothing to development, but its moments count", () => {
    const r = sampleVideoKeys([match({ status: "review" })]);
    expect(r.keys).toEqual([]);
    expect(r.approvedSampleMatchIds).toEqual([]);
    expect(r.sampleMatchIds).toEqual(["vmt_a"]);
  });

  it("a key a real approved match shares (same athlete, same kick-off) is left alone", () => {
    const r = sampleVideoKeys([
      match({}),
      match({ id: "vmt_real", sample: false, athleteIds: ["ath_2", "ath_9"] }),
    ]);
    expect(r.keys).toEqual([{ athleteId: "ath_1", measuredAt: sat.toISOString() }]);
    expect(r.ambiguous).toBe(1);
  });

  it("each key once, even when two sample matches share it", () => {
    const r = sampleVideoKeys([match({}), match({ id: "vmt_b", athleteIds: ["ath_1"] })]);
    expect(r.keys).toHaveLength(2);
    expect(r.approvedSampleMatchIds).toEqual(["vmt_a", "vmt_b"]);
  });
});

describe("sampleSkillKeys", () => {
  it("a sample attempt: its athlete, kind and time; a real attempt: nothing", () => {
    const r = sampleSkillKeys([
      attempt({}),
      attempt({ id: "ska_real", sample: false, createdAt: sun }),
    ]);
    expect(r.keys).toEqual([
      { athleteId: "ath_1", kind: "keepups", measuredAt: sat.toISOString() },
    ]);
    expect(r.attemptIds).toEqual(["ska_a"]);
    expect(r.ambiguous).toBe(0);
  });

  it("a real attempt at the same athlete, kind and time makes the key ambiguous", () => {
    const r = sampleSkillKeys([attempt({}), attempt({ id: "ska_real", sample: false })]);
    expect(r.keys).toEqual([]);
    expect(r.ambiguous).toBe(1);
  });

  it("another kind or athlete at the same time is a different key", () => {
    const r = sampleSkillKeys([
      attempt({}),
      attempt({ id: "ska_real", sample: false, kind: "cone_dribble" }),
      attempt({ id: "ska_other", sample: false, athleteId: "ath_2" }),
    ]);
    expect(r.keys).toHaveLength(1);
    expect(r.ambiguous).toBe(0);
  });
});

describe("purgeMode", () => {
  it("development and staging delete unless a report is asked for", () => {
    expect(purgeMode(false, {})).toBe("delete");
    expect(purgeMode(false, { reportOnly: true })).toBe("report");
    expect(purgeMode(false, { ownerConfirmedProduction: true })).toBe("delete");
  });

  it("production only reports unless the owner-confirmed flag is set", () => {
    expect(purgeMode(true, {})).toBe("report");
    expect(purgeMode(true, { ownerConfirmedProduction: false })).toBe("report");
    expect(purgeMode(true, { ownerConfirmedProduction: null })).toBe("report");
    expect(purgeMode(true, { ownerConfirmedProduction: true })).toBe("delete");
    expect(purgeMode(true, { ownerConfirmedProduction: true, reportOnly: true })).toBe("report");
  });
});

describe("auditIds", () => {
  it("sorted, each once, at most AUDIT_IDS_MAX", () => {
    expect(auditIds(["b", "a", "b"])).toEqual(["a", "b"]);
    const many = Array.from(
      { length: AUDIT_IDS_MAX + 5 },
      (_, i) => `id_${String(i).padStart(4, "0")}`,
    );
    expect(auditIds(many)).toHaveLength(AUDIT_IDS_MAX);
  });
});
