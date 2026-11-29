import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, facilities } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { opsWorld, type OpsWorld } from "../../../../academy/scheduling/src/__tests__/test-world";
import { HireExtraRow, HireTermsRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Venue income, slice 2 (wave 6): terms per space and the extras catalogue, behind `facilities.hireIncome`.
 * Off (the default, everywhere): every endpoint answers not_found before anything is read or stored. On: a manager
 * sets terms and extras, a stale version never wins, only `facilities.manage` writes, money is whole minor units,
 * and another academy sees and changes nothing.
 */

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());
const events = (action: string) =>
  spy.mock.calls.map(([e]) => e).filter((e) => e.action === action);

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const setFlag = (tenantId: string, value: boolean) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "facilities.hireIncome",
      value,
      reason: "test",
    },
    { authData: operator },
  );

const terms = {
  ending: "quote",
  minMinutes: 120,
  leadMinHours: 24,
  leadMaxDays: 60,
};
const extra = { name: "Floodlights", kind: "lights", priceMinor: 6000, unit: "hour" };

describe("hire income: terms and extras", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let pitch1: string;
  let pool: string;

  beforeAll(async () => {
    w = await opsWorld("hirea");
    other = await opsWorld("hireb");
    pitch1 = w.resources.pitch1;
    pool = w.resources.pool;
  });

  const owner = () => ({ authData: w.owner });
  const putTerms = (
    spaceId: string,
    version: number,
    over: Partial<typeof terms> & { maxMinutes?: number | null } = {},
    key = idem(),
  ) =>
    facilities.setHireTerms({ idempotencyKey: key, spaceId, version, ...terms, ...over }, owner());
  const addExtra = (over: Partial<typeof extra & { spaceIds: string[] }> = {}, key = idem()) =>
    facilities.createHireExtra({ idempotencyKey: key, ...extra, spaceIds: [], ...over }, owner());
  const rowCounts = async (who: OpsWorld) =>
    withTenant(await getOrm(), who.owner, async (em) => ({
      terms: await em.count(HireTermsRow, {}),
      extras: await em.count(HireExtraRow, {}),
    }));

  it("flag off (the default): every endpoint answers not_found, for every role, and stores nothing", async () => {
    const callers = [w.owner, w.frontDesk, w.coach, w.guardian];
    for (const authData of callers) {
      const as = { authData };
      for (const call of [
        () => facilities.hireTerms(as),
        () =>
          facilities.setHireTerms(
            { idempotencyKey: idem(), spaceId: pitch1, version: 0, ...terms },
            as,
          ),
        () =>
          facilities.setHireTermsOff({ idempotencyKey: idem(), spaceId: pitch1, version: 1 }, as),
        () => facilities.hireExtras(as),
        () => facilities.createHireExtra({ idempotencyKey: idem(), ...extra, spaceIds: [] }, as),
        () =>
          facilities.updateHireExtra(
            {
              idempotencyKey: idem(),
              extraId: "fhx_00000000000000000000000000",
              version: 1,
              ...extra,
              spaceIds: [],
            },
            as,
          ),
        () =>
          facilities.setHireExtraActive(
            {
              idempotencyKey: idem(),
              extraId: "fhx_00000000000000000000000000",
              version: 1,
              active: false,
            },
            as,
          ),
      ])
        await expect(call()).rejects.toMatchObject({ code: "not_found" });
    }
    expect(await rowCounts(w)).toEqual({ terms: 0, extras: 0 });
    expect(events("hire.terms_set")).toHaveLength(0);
  });

  it("flag on: a manager sets terms and reads them back; the audit holds ids and words only", async () => {
    await setFlag(w.tenantId, true);
    await setFlag(other.tenantId, true);
    expect((await facilities.hireTerms(owner())).terms).toEqual([]);

    const saved = await putTerms(pitch1, 0);
    expect(saved).toMatchObject({
      spaceId: pitch1,
      ending: "quote",
      minMinutes: 120,
      maxMinutes: null, // no longest hire named: the general limit of a day applies
      leadMinHours: 24,
      leadMaxDays: 60,
      version: 1,
      canManage: true,
    });
    const read = await facilities.hireTerms(owner());
    expect(read.terms.map((t) => [t.spaceId, t.version])).toEqual([[pitch1, 1]]);

    const set = events("hire.terms_set");
    expect(set).toHaveLength(1);
    expect(set[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { type: "facility", id: pitch1 },
    });
    expect(set[0]!.changes.map((c) => c.field)).toEqual([
      "version",
      "ending",
      "minMinutes",
      "leadMinHours",
      "leadMaxDays",
    ]);
  });

  it("changing the terms needs the current version: a stale one is refused and changes nothing", async () => {
    const next = await putTerms(pitch1, 1, { ending: "book_pay", minMinutes: 60 });
    expect(next).toMatchObject({ version: 2, ending: "book_pay", minMinutes: 60 });
    await expect(putTerms(pitch1, 1, { minMinutes: 30 })).rejects.toMatchObject({
      code: "aborted",
    });
    // a first write on a space that already has terms (version 0) is stale too
    await expect(putTerms(pitch1, 0)).rejects.toMatchObject({ code: "aborted" });
    const read = await facilities.hireTerms(owner());
    expect(read.terms[0]).toMatchObject({ version: 2, ending: "book_pay", minMinutes: 60 });
  });

  it("a replay with the same idempotency key returns the same answer and writes once", async () => {
    const key = idem();
    const first = await putTerms(pool, 0, {}, key);
    const again = await putTerms(pool, 0, {}, key);
    expect(again).toEqual(first);
    expect(events("hire.terms_set").filter((e) => e.target.id === pool)).toHaveLength(1);
  });

  it("terms the domain rule refuses are invalid_argument, and a venue or coach is not a space to hire", async () => {
    for (const bad of [
      { ending: "pay_later" },
      { minMinutes: 20 },
      { minMinutes: 7.5 },
      { leadMinHours: -1 },
      { leadMaxDays: 0 },
      { leadMaxDays: 367 },
      { leadMinHours: 24 * 60 },
    ])
      await expect(putTerms(w.resources.pitch2, 0, bad)).rejects.toMatchObject({
        code: "invalid_argument",
      });
    await expect(putTerms(w.resources.venue, 0)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(putTerms(w.resources.pitch2, 0, { minMinutes: 20 })).rejects.toMatchObject({
      message: expect.stringContaining("quarter hours"),
    });
    expect((await facilities.hireTerms(owner())).terms.map((t) => t.spaceId)).not.toContain(
      w.resources.pitch2,
    );
  });

  it("the longest hire is stored with the terms, read back, changed and cleared; bad values are refused (V5d)", async () => {
    const space = w.resources.pitch2;
    for (const maxMinutes of [0, 45, 60, 119, 121, 24 * 60 + 15, 1.5, 3_000_000_015])
      await expect(putTerms(space, 0, { maxMinutes }), String(maxMinutes)).rejects.toMatchObject({
        code: "invalid_argument",
      });
    expect((await facilities.hireTerms(owner())).terms.map((t) => t.spaceId)).not.toContain(space);
    // the shortest hire is 120 minutes: a longest hire of exactly that is allowed, and so is a full day
    const saved = await putTerms(space, 0, { maxMinutes: 240 });
    expect(saved).toMatchObject({ minMinutes: 120, maxMinutes: 240, version: 1 });
    expect(
      (await facilities.hireTerms(owner())).terms.find((t) => t.spaceId === space),
    ).toMatchObject({ maxMinutes: 240 });
    expect(await putTerms(space, 1, { maxMinutes: 24 * 60 })).toMatchObject({
      maxMinutes: 1440,
      version: 2,
    });
    // the audit names the longest hire only when one is set
    const last = events("hire.terms_set").at(-1)!;
    expect(last.changes.map((c) => c.field)).toContain("maxMinutes");
    // leaving it out clears it again: the general limit applies
    expect(await putTerms(space, 2)).toMatchObject({ maxMinutes: null, version: 3 });
    expect(await putTerms(space, 3, { maxMinutes: null })).toMatchObject({
      maxMinutes: null,
      version: 4,
    });
    // a longest hire below a raised shortest hire is refused too
    await expect(putTerms(space, 4, { minMinutes: 180, maxMinutes: 120 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("who may write: front desk reads but cannot write; a coach has no facilities access at all", async () => {
    const desk = { authData: w.frontDesk };
    const read = await facilities.hireTerms(desk);
    expect(read.terms.every((t) => t.canManage === false)).toBe(true);
    expect(read.terms.map((t) => t.spaceId)).toContain(pitch1);
    await expect(
      facilities.setHireTerms(
        { idempotencyKey: idem(), spaceId: pitch1, version: 2, ...terms },
        desk,
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      facilities.setHireTermsOff({ idempotencyKey: idem(), spaceId: pitch1, version: 2 }, desk),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      facilities.createHireExtra({ idempotencyKey: idem(), ...extra, spaceIds: [] }, desk),
    ).rejects.toMatchObject({ code: "permission_denied" });

    const coach = { authData: w.coach };
    await expect(facilities.hireTerms(coach)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(facilities.hireExtras(coach)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      facilities.setHireTerms(
        { idempotencyKey: idem(), spaceId: pitch1, version: 2, ...terms },
        coach,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(
      (await facilities.hireTerms(owner())).terms.find((t) => t.spaceId === pitch1)?.version,
    ).toBe(2);
  });

  it("taking a space off hire removes its terms: stale version refused, then it works once, then nothing to switch off", async () => {
    await expect(
      facilities.setHireTermsOff({ idempotencyKey: idem(), spaceId: pitch1, version: 1 }, owner()),
    ).rejects.toMatchObject({ code: "aborted" });
    const off = await facilities.setHireTermsOff(
      { idempotencyKey: idem(), spaceId: pitch1, version: 2 },
      owner(),
    );
    expect(off).toEqual({ spaceId: pitch1, forHire: false });
    expect((await facilities.hireTerms(owner())).terms.map((t) => t.spaceId)).not.toContain(pitch1);
    expect(events("hire.terms_off")).toHaveLength(1);
    expect(events("hire.terms_off")[0]).toMatchObject({ target: { id: pitch1 } });
    await expect(
      facilities.setHireTermsOff({ idempotencyKey: idem(), spaceId: pitch1, version: 2 }, owner()),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("an extra is created, listed, updated and switched; the audit never holds its name", async () => {
    const made = await addExtra({ spaceIds: [pitch1] });
    expect(made).toMatchObject({
      name: "Floodlights",
      kind: "lights",
      priceMinor: 6000,
      unit: "hour",
      spaceIds: [pitch1],
      active: true,
      version: 1,
    });
    expect(made.id).toMatch(/^fhx_/);
    const created = events("hire.extra_created");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ target: { type: "hire_extra", id: made.id } });
    expect(JSON.stringify(created[0])).not.toContain("Floodlights");

    const updated = await facilities.updateHireExtra(
      {
        idempotencyKey: idem(),
        extraId: made.id,
        version: 1,
        name: "Pitch floodlights",
        kind: "lights",
        priceMinor: 7500,
        unit: "hour",
        spaceIds: [pitch1, pool],
      },
      owner(),
    );
    expect(updated).toMatchObject({ priceMinor: 7500, version: 2, spaceIds: [pitch1, pool] });
    expect(JSON.stringify(events("hire.extra_updated"))).not.toContain("Pitch floodlights");
    // a stale version is refused
    await expect(
      facilities.updateHireExtra(
        {
          idempotencyKey: idem(),
          extraId: made.id,
          version: 1,
          ...extra,
          spaceIds: [],
        },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "aborted" });

    // switched off: managers still list it, front desk does not
    const off = await facilities.setHireExtraActive(
      { idempotencyKey: idem(), extraId: made.id, version: 2, active: false },
      owner(),
    );
    expect(off).toMatchObject({ active: false, version: 3 });
    expect(events("hire.extra_switched")[0]!.changes.map((c) => c.field)).toEqual([
      "version",
      "active",
    ]);
    expect((await facilities.hireExtras(owner())).extras.map((e) => e.id)).toContain(made.id);
    expect(
      (await facilities.hireExtras({ authData: w.frontDesk })).extras.map((e) => e.id),
    ).not.toContain(made.id);
    await expect(
      facilities.setHireExtraActive(
        { idempotencyKey: idem(), extraId: made.id, version: 2, active: true },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    await expect(
      facilities.setHireExtraActive(
        { idempotencyKey: idem(), extraId: made.id, version: 3, active: true },
        { authData: w.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("a price must be whole minor units of at least 0; a name, kind and unit are checked too", async () => {
    for (const bad of [
      { priceMinor: -1 },
      { priceMinor: 10.5 },
      // not serialisable (NaN, Infinity) cannot be sent at all; the over-limit numbers can, and are refused
      { priceMinor: 10_000_001 },
      { priceMinor: 3_000_000_000 },
      { name: "   " },
      { name: "x".repeat(81) },
      { kind: "tickets" },
      { unit: "day" },
    ])
      await expect(addExtra(bad)).rejects.toMatchObject({ code: "invalid_argument" });
    // free is allowed: 0 is a whole amount of at least 0
    expect(
      await addExtra({ name: "Water", kind: "equipment", priceMinor: 0, unit: "booking" }),
    ).toMatchObject({
      priceMinor: 0,
    });
    await expect(
      facilities.updateHireExtra(
        {
          idempotencyKey: idem(),
          extraId: (await facilities.hireExtras(owner())).extras[0]!.id,
          version: 99,
          ...extra,
          priceMinor: -5,
          spaceIds: [],
        },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("an extra offered on another academy's space, a venue or an unknown id is refused, the same way", async () => {
    for (const spaceIds of [
      [other.resources.pitch1],
      [w.resources.venue],
      ["res_00000000000000000000000000"],
      [pitch1, other.resources.pool],
    ])
      await expect(addExtra({ spaceIds })).rejects.toMatchObject({
        code: "invalid_argument",
        message: expect.stringContaining("of this academy"),
      });
  });

  it("another academy reads and changes none of it (list, update, switch, terms)", async () => {
    const theirs = { authData: other.owner };
    const mineExtras = (await facilities.hireExtras(owner())).extras;
    const mine = mineExtras[0]!;
    const termsBefore = (await facilities.hireTerms(owner())).terms;
    expect(termsBefore.length).toBeGreaterThan(0);

    expect((await facilities.hireTerms(theirs)).terms).toEqual([]);
    expect((await facilities.hireExtras(theirs)).extras).toEqual([]);
    await expect(
      facilities.setHireTerms(
        { idempotencyKey: idem(), spaceId: pool, version: 1, ...terms, ending: "contact" },
        theirs,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      facilities.setHireTermsOff({ idempotencyKey: idem(), spaceId: pool, version: 1 }, theirs),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      facilities.updateHireExtra(
        {
          idempotencyKey: idem(),
          extraId: mine.id,
          version: mine.version,
          ...extra,
          spaceIds: [],
        },
        theirs,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      facilities.setHireExtraActive(
        { idempotencyKey: idem(), extraId: mine.id, version: mine.version, active: false },
        theirs,
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    expect((await facilities.hireTerms(owner())).terms).toEqual(termsBefore);
    expect((await facilities.hireExtras(owner())).extras).toEqual(mineExtras);
    expect(await rowCounts(other)).toEqual({ terms: 0, extras: 0 });
  });

  it("a manager of another branch of the same academy cannot touch this branch's terms or extras", async () => {
    const outsider = {
      authData: authAs({
        tenantID: w.tenantId,
        grants: [grant("branch_manager", `${w.rootPath}.elsewhere`)],
      }),
    };
    const refused = { code: expect.stringMatching(/not_found|invalid_argument|permission_denied/) };
    const before = await rowCounts(w);
    const made = await addExtra({ spaceIds: [pitch1] });
    const stored = await rowCounts(w);

    // terms for a space outside their scope
    await expect(
      facilities.setHireTerms(
        { idempotencyKey: idem(), spaceId: pitch1, version: 0, ...terms },
        outsider,
      ),
    ).rejects.toMatchObject(refused);
    await expect(
      facilities.setHireTermsOff({ idempotencyKey: idem(), spaceId: pitch1, version: 1 }, outsider),
    ).rejects.toMatchObject(refused);
    // an extra that names a space outside their scope, and one that is anchored there
    await expect(
      facilities.createHireExtra(
        { idempotencyKey: idem(), ...extra, spaceIds: [pitch1] },
        outsider,
      ),
    ).rejects.toMatchObject(refused);
    await expect(
      facilities.updateHireExtra(
        {
          idempotencyKey: idem(),
          extraId: made.id,
          version: made.version,
          ...extra,
          priceMinor: 1,
          spaceIds: [pitch1],
        },
        outsider,
      ),
    ).rejects.toMatchObject(refused);
    await expect(
      facilities.setHireExtraActive(
        { idempotencyKey: idem(), extraId: made.id, version: made.version, active: false },
        outsider,
      ),
    ).rejects.toMatchObject(refused);

    // nothing changed: the extra keeps its price and its version, and no row was added
    expect(await rowCounts(w)).toEqual(stored);
    expect(stored.extras).toBe(before.extras + 1);
    const list = await facilities.hireExtras(owner());
    expect(list.extras.find((x) => x.id === made.id)).toMatchObject({
      priceMinor: extra.priceMinor,
      version: made.version,
      active: true,
    });
  });

  it("flag off again: the same academy is not_found once more, and what was stored stays untouched", async () => {
    const before = await rowCounts(w);
    await setFlag(w.tenantId, false);
    await expect(facilities.hireTerms(owner())).rejects.toMatchObject({ code: "not_found" });
    await expect(facilities.hireExtras(owner())).rejects.toMatchObject({ code: "not_found" });
    expect(await rowCounts(w)).toEqual(before);
  });
});
