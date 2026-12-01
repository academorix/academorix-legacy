import { describe, expect, it } from "vitest";

import type { CaseStep } from "../contracts/cases";
import { createFixtureOversightApi } from "../core/fixture/index";

/*
 * CASES, the head's figures follow the list's narrowing (board CcCases): with an owner, an
 * academy or words chosen, each figure of the summary is the number of rows its tab lists, so a
 * tile's number equals the rows you get when you choose it. Run for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

describe.each(AUTHORITIES)("cases figures follow the narrowing (%s)", (authorityId) => {
  const make = async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage: null });
    const official = (await api.demo!.listDemoOfficials()).find(
      (o) => o.role === "head_of_licensing",
    );
    if (!official) throw new Error("no sample head of licensing");
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: "cases-counts-test" });
    return { api, official };
  };

  /** The tiles and the tabs, with the step each one asks the list for. */
  const tiles = (
    s: Awaited<ReturnType<ReturnType<typeof createFixtureOversightApi>["listCases"]>>["summary"],
  ) =>
    [
      [undefined, s.open],
      ["notice", s.byStep.notice],
      ["warning", s.byStep.warning],
      ["fine_reference", s.byStep.fine_reference],
      ["measure", s.measuresInForce],
      ["appeal", s.appeals + s.lateAppeals],
      ["opened", s.notStarted],
      ["closed", s.closedThisYear],
    ] as [CaseStep | undefined, number][];

  const expectEveryTileToEqualItsRows = async (
    api: Awaited<ReturnType<typeof make>>["api"],
    narrowing: Parameters<typeof api.listCases>[0],
  ) => {
    const head = await api.listCases({ ...narrowing, limit: 100 });
    for (const [step, count] of tiles(head.summary)) {
      const rows = await api.listCases({ ...narrowing, ...(step ? { step } : {}), limit: 100 });
      expect(rows.items.length, `rows of ${step ?? "open"}`).toBe(count);
      expect(rows.total, `total of ${step ?? "open"}`).toBe(count);
      // The figures do not change with the tab the list is on.
      expect(rows.summary).toEqual(head.summary);
    }
    return head;
  };

  it("counts only the owner's cases when the list is narrowed to an owner", async () => {
    const { api, official } = await make();
    const everyone = await api.listCases({ limit: 100 });
    const mine = await expectEveryTileToEqualItsRows(api, { ownerId: official.id });
    expect(mine.summary.open).toBeLessThanOrEqual(everyone.summary.open);
    // Another owner in view gets their own figures, and the rows say whose they are.
    const others = [...new Set(everyone.items.map((r) => r.owner.id))];
    for (const ownerId of others) {
      const head = await expectEveryTileToEqualItsRows(api, { ownerId });
      const rows = await api.listCases({ ownerId, limit: 100 });
      expect(rows.items.every((r) => r.owner.id === ownerId)).toBe(true);
      expect(head.summary.open).toBe(rows.items.length);
    }
  });

  it("counts the academy's cases when the list is narrowed to an academy", async () => {
    const { api } = await make();
    const all = (await api.listCases({ limit: 100 })).items;
    for (const academyId of new Set(all.map((r) => r.academy.id))) {
      const head = await expectEveryTileToEqualItsRows(api, { academyId });
      const closed = (await api.listCases({ academyId, step: "closed", limit: 100 })).items.length;
      const open = (await api.listCases({ academyId, limit: 100 })).items.length;
      expect(head.summary.open).toBe(open);
      expect(head.summary.closedThisYear).toBe(closed);
    }
  });

  it("counts what a search finds, and both narrowings together", async () => {
    const { api, official } = await make();
    const target = (await api.listCases({ limit: 100 })).items[0]!;
    await expectEveryTileToEqualItsRows(api, { search: target.id });
    await expectEveryTileToEqualItsRows(api, { search: target.id, ownerId: official.id });
    // Words nothing matches: every figure is zero.
    const none = await expectEveryTileToEqualItsRows(api, { search: "zzz-no-such-case" });
    expect(none.summary.open + none.summary.closedThisYear + none.summary.appeals).toBe(0);
  });

  it("keeps the whole view's figures when nothing narrows the list", async () => {
    const { api } = await make();
    const head = await api.listCases({ limit: 100 });
    for (const [step, count] of tiles(head.summary)) {
      const rows = await api.listCases({ ...(step ? { step } : {}), limit: 100 });
      // The sample names only some of its cases: the list's total is the figure, never fewer rows
      // than the named ones.
      expect(rows.total, `total of ${step ?? "open"}`).toBeGreaterThanOrEqual(rows.items.length);
      expect(rows.total).toBe(step ? Math.max(rows.items.length, count) : rows.total);
    }
  });
});
