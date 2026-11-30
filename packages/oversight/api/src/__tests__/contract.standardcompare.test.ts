import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `standardcompare-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string) {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
      if (!official) throw new Error(`no sample official with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

/*
 * COMPARE VERSIONS (board CcStandards, the "Compare versions" button): the version in force and
 * the draft of the next side by side, read only. The board draws the button and no compare page;
 * the answer carries every field a version can differ in (weight, gate, renewal, grace, measure,
 * verifier) so that the compare and the pack's own change list never disagree.
 */
describe.each(AUTHORITIES)("compare standard versions (%s)", (authorityId) => {
  it("is a read in the standards domain", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.compareStandardPacks).toBe("standards");
    expect(OVERSIGHT_WRITES).not.toContain("compareStandardPacks");
  });

  it("puts the version in force beside the draft and finds what the draft changed", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const cmp = await api.compareStandardPacks();
    expect(cmp.from.status).toBe("in_force");
    expect(cmp.to.status).toBe("draft");
    expect(cmp.changed + cmp.unchanged).toBe(cmp.rows.length);
    expect(cmp.rows).toHaveLength(cmp.totals.standards.to!);
    // The draft's one change is listed first and is the same one the pack's draft names.
    const draft = await api.getStandardPack({ packId: cmp.to.id });
    expect(cmp.changed).toBe(draft.draft!.changes.length);
    expect(cmp.rows.slice(0, cmp.changed).every((r) => r.changed)).toBe(true);
    expect(cmp.rows.slice(cmp.changed).every((r) => !r.changed)).toBe(true);
    const moved = cmp.rows[0]!;
    expect(draft.draft!.changes.map((c) => c.key)).toContain(moved.key);
    expect(moved.renewal.from).not.toBe(moved.renewal.to);
    // Points add up the same in both versions; pillars carry the same weights.
    expect(cmp.totals.points.from).toBe(cmp.totals.points.to);
    expect(cmp.pillars.every((p) => p.weight.from === p.weight.to)).toBe(true);
    expect(cmp.totals.gates.from).toBe(cmp.from.gates);
    expect(cmp.totals.gates.to).toBe(cmp.to.gates);
    // No academy, official or child is part of it.
    expect(JSON.stringify(cmp.rows)).not.toMatch(/ATH-|"name"/);
  });

  it("shows a gate saved into the draft as a change, and forgets it on reset", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.compareStandardPacks();
    const std = before.rows.find((r) => !r.changed && r.gate.from === false)!;
    await api.saveStandardChange({
      standardId: std.standardId,
      gate: true,
      grace: "keep",
      why: "Safe practice must be met by every academy",
      idempotencyKey: key(),
    });
    const after = await api.compareStandardPacks();
    expect(after.changed).toBe(before.changed + 1);
    expect(after.totals.gates.to).toBe(before.totals.gates.to! + 1);
    const row = after.rows.find((r) => r.key === std.key)!;
    expect(row.gate).toEqual({ from: false, to: true });

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect((await api.compareStandardPacks()).changed).toBe(before.changed);
  });

  it("compares every field a version can differ in, and says which ones differ", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const cmp = await api.compareStandardPacks();
    for (const row of cmp.rows) {
      expect(row.changed).toBe(row.differs.length > 0);
      expect(row.verifiers.from?.length).toBeGreaterThan(0);
      expect(row.verifiers.to).toEqual(row.verifiers.from);
    }
    // The draft's one change is the renewal; nothing else differs in it.
    const moved = cmp.rows[0]!;
    expect(moved.differs).toEqual(["renewal"]);
    // A standard with a grace and a measure says so in both versions.
    const board = cmp.rows.find((r) => r.grace.from !== null)!;
    expect(board.grace).toEqual({ from: "keep", to: "keep" });
    expect(board.measure.from).toEqual(board.measure.to);
    expect(board.measure.from).not.toBeNull();
    // A standard without them has none, in both.
    const plain = cmp.rows.find((r) => r.grace.from === null)!;
    expect(plain.grace).toEqual({ from: null, to: null });
    expect(plain.measure).toEqual({ from: null, to: null });
  });

  it("shows a grace removed in the draft as a change, as the pack's own change list does", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.compareStandardPacks();
    const board = before.rows.find((r) => r.grace.from === "keep")!;
    await api.saveStandardChange({
      standardId: board.standardId,
      gate: board.gate.from!,
      grace: "none",
      why: "New adults wait for the check before they work with children",
      idempotencyKey: key(),
    });
    const after = await api.compareStandardPacks();
    expect(after.changed).toBe(before.changed + 1);
    const row = after.rows.find((r) => r.key === board.key)!;
    expect(row.grace).toEqual({ from: "keep", to: "none" });
    expect(row.differs).toEqual(["grace"]);
    // The comparison and the pack's change list touch the same standards.
    const draft = await api.getStandardPack({ packId: after.to.id });
    const touched = new Set(draft.draft!.changes.map((c) => c.key));
    expect(after.changed).toBe(touched.size);
    expect(
      after.rows
        .filter((r) => r.changed)
        .map((r) => r.key)
        .sort(),
    ).toEqual([...touched].sort());
  });

  it("refuses the same version twice, another authority's pack and an unknown pack", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { packs } = await api.listStandardPacks();
    const inForce = packs.find((p) => p.status === "in_force")!;
    const foreign = packs.find((p) => p.status === "foreign")!;
    expect(
      isApiError(
        await failure(() => api.compareStandardPacks({ from: inForce.id, to: inForce.id })),
        "invalid_argument",
      ),
    ).toBe(true);
    expect(
      isApiError(
        await failure(() => api.compareStandardPacks({ to: foreign.id })),
        "invalid_argument",
      ),
    ).toBe(true);
    expect(
      isApiError(
        await failure(() => api.compareStandardPacks({ to: "pack_nothing" })),
        "not_found",
      ),
    ).toBe(true);
  });

  it("is for officials with the standards section", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("call_centre");
    const denied = await failure(() => api.compareStandardPacks());
    expect(isApiError(denied, "permission_denied") || isApiError(denied, "not_found")).toBe(true);
  });
});
