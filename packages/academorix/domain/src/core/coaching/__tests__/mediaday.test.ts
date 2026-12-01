import { describe, expect, it } from "vitest";

import {
  FAKE_PORTRAIT_COST_MICROS,
  PORTRAIT_CAPABILITY,
  PORTRAIT_COST_MAX_MICROS,
  PORTRAIT_MAX_ATTEMPTS,
  PORTRAIT_METHOD,
  PORTRAIT_PROVIDER_ALLOW,
  PORTRAIT_STATUSES,
  canMovePortrait,
  checkPortraitRequest,
  checkPortraitResult,
  fakePortraitProvider,
  isAllowedPortraitProvider,
  isLivePortrait,
  mayRetryPortrait,
  type PortraitStatus,
} from "../mediaday";
import { MICROS_PER_CREDIT } from "../../ai/ai-credits";

const bytes = (n: number) => new Uint8Array(n).fill(1);

describe("portrait job states", () => {
  it("only the listed moves are allowed, and a finished job stays finished", () => {
    expect(canMovePortrait("queued", "running")).toBe(true);
    expect(canMovePortrait("queued", "cancelled")).toBe(true);
    expect(canMovePortrait("running", "succeeded")).toBe(true);
    expect(canMovePortrait("running", "failed")).toBe(true);
    expect(canMovePortrait("failed", "queued")).toBe(true);
    for (const from of ["succeeded", "cancelled"] as const)
      for (const to of PORTRAIT_STATUSES) expect(canMovePortrait(from, to)).toBe(false);
    expect(canMovePortrait("queued", "succeeded")).toBe(false);
    expect(canMovePortrait("running", "cancelled")).toBe(false);
  });

  it("only queued and running are live", () => {
    const live = PORTRAIT_STATUSES.filter((s: PortraitStatus) => isLivePortrait(s));
    expect(live).toEqual(["queued", "running"]);
  });

  it("a failed job retries below the attempts cap only", () => {
    expect(mayRetryPortrait("failed", PORTRAIT_MAX_ATTEMPTS - 1)).toBe(true);
    expect(mayRetryPortrait("failed", PORTRAIT_MAX_ATTEMPTS)).toBe(false);
    expect(mayRetryPortrait("succeeded", 0)).toBe(false);
  });
});

describe("checkPortraitRequest", () => {
  it("wants one reference photo and one to six different kit photos", () => {
    expect(checkPortraitRequest({ referenceFileId: "f1", kitFileIds: ["k1"] })).toEqual({
      ok: true,
    });
    expect(checkPortraitRequest({ referenceFileId: null, kitFileIds: ["k1"] })).toEqual({
      ok: false,
      reason: "no_reference",
    });
    expect(checkPortraitRequest({ referenceFileId: "f1", kitFileIds: [] })).toEqual({
      ok: false,
      reason: "no_kit",
    });
    expect(
      checkPortraitRequest({
        referenceFileId: "f1",
        kitFileIds: ["a", "b", "c", "d", "e", "f", "g"],
      }),
    ).toEqual({ ok: false, reason: "too_many_kit" });
    expect(checkPortraitRequest({ referenceFileId: "f1", kitFileIds: ["k1", "k1"] })).toEqual({
      ok: false,
      reason: "duplicate_file",
    });
    expect(checkPortraitRequest({ referenceFileId: "k1", kitFileIds: ["k1"] })).toEqual({
      ok: false,
      reason: "duplicate_file",
    });
  });
});

describe("the provider", () => {
  it("only the fake is allowed until the privacy assessment is signed", () => {
    expect(PORTRAIT_PROVIDER_ALLOW).toEqual(["fake"]);
    expect(isAllowedPortraitProvider("fake")).toBe(true);
    expect(isAllowedPortraitProvider("anything-else")).toBe(false);
  });

  it("the fake is deterministic, offline and uses only the product's method", async () => {
    const p = fakePortraitProvider();
    const input = {
      reference: { mime: "image/jpeg", bytes: bytes(10) },
      kit: [{ mime: "image/jpeg", bytes: bytes(5) }],
      method: PORTRAIT_METHOD,
    };
    const a = await p.create(input);
    const b = await p.create(input);
    expect(a).toEqual(b);
    expect(a.ok && a.portrait.mime).toBe("image/png");
    expect(await p.create({ ...input, method: "free text from a user" })).toEqual({
      ok: false,
      failure: "method_not_allowed",
    });
    await p.remove("x");
    await p.remove("x");
    expect(p.removed).toEqual(["x", "x"]);
  });
});

describe("checkPortraitResult", () => {
  const ok = (mime: string, n: number, costMicros = FAKE_PORTRAIT_COST_MICROS) => ({
    ok: true as const,
    providerRef: "r",
    portrait: { mime, bytes: bytes(n) },
    costMicros,
  });
  it("accepts a non-empty image and refuses anything else", () => {
    expect(checkPortraitResult(ok("image/png", 3))).toEqual({ ok: true });
    expect(checkPortraitResult(ok("image/png", 0))).toEqual({ ok: false, reason: "no_image" });
    expect(checkPortraitResult(ok("application/pdf", 3))).toEqual({
      ok: false,
      reason: "bad_type",
    });
    expect(checkPortraitResult(ok("image/png", 3), "free-text")).toEqual({
      ok: false,
      reason: "wrong_method",
    });
  });
  it("refuses a reported cost that is not a whole, sane number of micro-US$", () => {
    for (const bad of [-1, 1.5, Number.NaN, PORTRAIT_COST_MAX_MICROS + 1])
      expect(checkPortraitResult(ok("image/png", 3, bad))).toEqual({
        ok: false,
        reason: "bad_cost",
      });
    expect(checkPortraitResult(ok("image/png", 3, 0))).toEqual({ ok: true });
    expect(checkPortraitResult(ok("image/png", 3, PORTRAIT_COST_MAX_MICROS))).toEqual({ ok: true });
  });
  it("tags the use on the shared AI ledger and prices the fake at four credits", () => {
    expect(PORTRAIT_CAPABILITY).toBe("mediaday.portrait");
    expect(FAKE_PORTRAIT_COST_MICROS / MICROS_PER_CREDIT).toBe(4);
  });
});
