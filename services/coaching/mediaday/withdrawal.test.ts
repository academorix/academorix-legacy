import { describe, expect, it } from "vitest";

import {
  type ConsentChangeMessage,
  isEmptyWithdrawal,
  planPortraitWithdrawal,
  PORTRAIT_CONSENT_KIND,
  PORTRAIT_PURGE_ORDER,
  portraitWithdrawalAudit,
  portraitWithdrawalOf,
  type WithdrawalJob,
} from "./withdrawal";

/* MD-7 (ACA-1106): a withdrawn AI-portrait consent deletes the portrait, the reference photo and the
 * provider copy of every job made up to the withdrawal; newer jobs keep their files. */

const AT = new Date("2026-11-20T12:00:00.000Z");
const RECEIVED = new Date("2026-11-20T12:05:00.000Z");
const allowed = (p: string) => p === "fake";

const msg = (over: Partial<ConsentChangeMessage> = {}): ConsentChangeMessage => ({
  version: 1,
  dedupeKey: "consent:ath_1:ai_portrait:2026-11-20T12:00:00.000Z",
  tenantId: "ten_1",
  athleteId: "ath_1",
  kind: PORTRAIT_CONSENT_KIND,
  granted: false,
  occurredAt: AT.toISOString(),
  ...over,
});

const job = (id: string, createdAt: string, over: Partial<WithdrawalJob> = {}): WithdrawalJob => ({
  id,
  createdAt: new Date(createdAt),
  provider: "fake",
  providerRef: `prov-${id}`,
  referenceFileId: `ref-${id}`,
  kitFileIds: [`kit-${id}`],
  resultFileId: `res-${id}`,
  ...over,
});

describe("portraitWithdrawalOf", () => {
  it("acts on a withdrawn ai_portrait consent, bounded by its own time", () => {
    expect(portraitWithdrawalOf(msg(), RECEIVED)).toEqual({
      tenantId: "ten_1",
      athleteId: "ath_1",
      before: AT,
      dedupeKey: msg().dedupeKey,
      boundedByReceipt: false,
    });
  });

  it("ignores a grant, another kind and another version", () => {
    expect(portraitWithdrawalOf(msg({ granted: true }), RECEIVED)).toBeNull();
    expect(portraitWithdrawalOf(msg({ kind: "photo" }), RECEIVED)).toBeNull();
    expect(portraitWithdrawalOf(msg({ kind: "ai" }), RECEIVED)).toBeNull();
    expect(portraitWithdrawalOf(msg({ version: 2 }), RECEIVED)).toBeNull();
  });

  it("ignores a message without a tenant or athlete", () => {
    expect(portraitWithdrawalOf(msg({ tenantId: "" }), RECEIVED)).toBeNull();
    expect(portraitWithdrawalOf(msg({ athleteId: "" }), RECEIVED)).toBeNull();
  });

  it("falls back to the receipt time when the message time cannot be read", () => {
    const w = portraitWithdrawalOf(msg({ occurredAt: "not a date" }), RECEIVED);
    expect(w?.before).toEqual(RECEIVED);
    expect(w?.boundedByReceipt).toBe(true);
  });
});

describe("planPortraitWithdrawal", () => {
  it("deletes the provider copy, reference, kit, portrait and row of every older job", () => {
    const plan = planPortraitWithdrawal(
      [job("a", "2026-11-01T00:00:00Z"), job("b", "2026-11-20T12:00:00Z")],
      AT,
      allowed,
    );
    expect(plan).toEqual({
      jobIds: ["a", "b"],
      providerCopies: [
        { provider: "fake", ref: "prov-a" },
        { provider: "fake", ref: "prov-b" },
      ],
      unreachable: [],
      files: { reference: ["ref-a", "ref-b"], kit: ["kit-a", "kit-b"], result: ["res-a", "res-b"] },
      kept: 0,
    });
  });

  it("keeps a job made after the withdrawal, and a reference photo it shares", () => {
    const plan = planPortraitWithdrawal(
      [
        job("old", "2026-11-10T00:00:00Z", { referenceFileId: "ref-shared" }),
        job("new", "2026-11-21T00:00:00Z", { referenceFileId: "ref-shared" }),
      ],
      AT,
      allowed,
    );
    expect(plan.jobIds).toEqual(["old"]);
    expect(plan.providerCopies).toEqual([{ provider: "fake", ref: "prov-old" }]);
    expect(plan.files).toEqual({ reference: [], kit: ["kit-old"], result: ["res-old"] });
    expect(plan.kept).toBe(1);
  });

  it("skips jobs that never reached the provider or never made a portrait", () => {
    const plan = planPortraitWithdrawal(
      [
        job("q", "2026-11-10T00:00:00Z", {
          providerRef: null,
          resultFileId: null,
          kitFileIds: null,
        }),
      ],
      AT,
      allowed,
    );
    expect(plan.providerCopies).toEqual([]);
    expect(plan.files).toEqual({ reference: ["ref-q"], kit: [], result: [] });
    expect(plan.jobIds).toEqual(["q"]);
  });

  it("lists a copy held by a provider off the allow-list instead of leaving it silently", () => {
    const plan = planPortraitWithdrawal(
      [job("x", "2026-11-10T00:00:00Z", { provider: "retired" })],
      AT,
      allowed,
    );
    expect(plan.providerCopies).toEqual([]);
    expect(plan.unreachable).toEqual([{ provider: "retired", jobId: "x" }]);
    expect(plan.jobIds).toEqual(["x"]);
  });

  it("de-duplicates files and provider copies shared between older jobs", () => {
    const plan = planPortraitWithdrawal(
      [
        job("a", "2026-11-01T00:00:00Z", {
          referenceFileId: "r",
          kitFileIds: ["k"],
          providerRef: "p",
        }),
        job("b", "2026-11-02T00:00:00Z", {
          referenceFileId: "r",
          kitFileIds: ["k"],
          providerRef: "p",
        }),
      ],
      AT,
      allowed,
    );
    expect(plan.files.reference).toEqual(["r"]);
    expect(plan.files.kit).toEqual(["k"]);
    expect(plan.providerCopies).toEqual([{ provider: "fake", ref: "p" }]);
  });

  it("plans nothing on a redelivery after the rows are gone", () => {
    const plan = planPortraitWithdrawal([], AT, allowed);
    expect(isEmptyWithdrawal(plan)).toBe(true);
    expect(portraitWithdrawalAudit(portraitWithdrawalOf(msg(), RECEIVED)!, plan)).toBeNull();
  });
});

describe("portraitWithdrawalAudit", () => {
  it("records counts and ids only, keyed to the consent message", () => {
    const w = portraitWithdrawalOf(msg(), RECEIVED)!;
    const plan = planPortraitWithdrawal(
      [job("a", "2026-11-01T00:00:00Z"), job("n", "2026-11-22T00:00:00Z")],
      AT,
      allowed,
    );
    const line = portraitWithdrawalAudit(w, plan)!;
    expect(line.action).toBe("portrait.withdrawn");
    expect(line.target).toEqual({ type: "portrait", id: "ath_1", athleteId: "ath_1" });
    expect(line.dedupeKey).toBe(`portrait.withdrawn:ath_1:${w.dedupeKey}`);
    expect(Object.fromEntries(line.changes.map((c) => [c.field, c.after]))).toEqual({
      portraitsDeleted: 1,
      providerCopiesDeleted: 1,
      providerCopiesUnreachable: 0,
      filesDeleted: 3,
      portraitsKept: 1,
    });
    const text = JSON.stringify(line);
    for (const leak of ["prov-a", "ref-a", "kit-a", "res-a"]) expect(text).not.toContain(leak);
  });
});

describe("PORTRAIT_PURGE_ORDER", () => {
  it("deletes the provider copy first and the job rows last", () => {
    expect(PORTRAIT_PURGE_ORDER[0]).toBe("provider_copy");
    expect(PORTRAIT_PURGE_ORDER.at(-1)).toBe("job_rows");
  });
});
