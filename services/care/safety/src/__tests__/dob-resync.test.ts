/**
 * @file dob-resync.test.ts
 * @description The one-off birth date resync (ACA-2584 f2) against the database: it fills an empty
 * copy from people, never replaces a set one, a second run changes nothing, an athlete people has
 * no date for stays empty and is counted, a dry run writes nothing, archived athletes are skipped,
 * each academy is its own (RLS), and the audit line carries counts only, never a date.
 */
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  resyncBirthDatesFor,
  runDobResync,
  type PeopleBirthDates,
} from "../modules/safety/actions/dob-resync";
import { DOB_RESYNCED } from "../modules/safety/functions/dob-resync-rule";
import { AthleteRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { careWorld, type CareWorld } from "./test-world";

afterEach(() => vi.restoreAllMocks());

const as = (authData: AuthData) => ({ authData });

let n = 0;
/** One athlete copy in world `w` with the birth date given (and the status, when given). */
async function athlete(w: CareWorld, dateOfBirth: string, status?: string): Promise<string> {
  n++;
  const id = newPublicId("athlete");
  await safety.syncAthlete(
    {
      athleteId: id,
      scopePath: w.u10.path,
      firstName: `Rana${n}`,
      lastName: `Resync${n}`,
      dateOfBirth,
      athleteUserId: null,
      ...(status ? { status } : {}),
    },
    as(w.owner),
  );
  return id;
}

/** The birth date safety holds for the athlete now. */
async function dobOf(w: CareWorld, id: string): Promise<string> {
  return withTenant(await getOrm(), w.owner, async (em) => {
    const x = await em.findOneOrFail(
      AthleteRow,
      { id: id as never },
      { filters: { scope: false } },
    );
    return x.dateOfBirth;
  });
}

/** people's answer, as the resync reads it. */
const peopleSays =
  (dates: Record<string, string>): PeopleBirthDates =>
  async () =>
    new Map(Object.entries(dates));

/** The resync's audit lines published since `spy` started. */
const resyncLines = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls
    .map((c) => c[0] as { action: string; tenantId: string })
    .filter((m) => m.action === DOB_RESYNCED);

describe("the birth date resync (ACA-2584 f2)", () => {
  let fresh = 0;
  const world = () => careWorld(`sdr${++fresh}`);

  it("fills an empty copy from people, leaves a set one alone, and a second run changes 0", async () => {
    const W = await world();
    const empty = await athlete(W, "");
    const set = await athlete(W, "2012-02-02");
    const read = peopleSays({ [empty]: "2014-06-02", [set]: "2010-10-10" });
    const spy = vi.spyOn(auditRecorded, "publish");

    expect(await resyncBirthDatesFor(W.tenantId, { dryRun: false, read })).toEqual({
      empty: 1,
      filled: 1,
      leftEmpty: 0,
    });
    expect(await dobOf(W, empty)).toBe("2014-06-02");
    expect(await dobOf(W, set)).toBe("2012-02-02");

    // One audit line, counts only: no athlete id, no name and never the date.
    const lines = resyncLines(spy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ tenantId: W.tenantId });
    const text = JSON.stringify(lines[0]);
    expect(text).not.toContain("2014-06-02");
    expect(text).not.toContain(empty);
    expect(text).not.toContain("Resync");

    // Idempotent: nothing is empty any more, so nothing changes and nothing is audited.
    expect(await resyncBirthDatesFor(W.tenantId, { dryRun: false, read })).toEqual({
      empty: 0,
      filled: 0,
      leftEmpty: 0,
    });
    expect(await dobOf(W, empty)).toBe("2014-06-02");
    expect(resyncLines(spy)).toHaveLength(1);
  });

  it("never replaces a set birth date, even an unreadable one", async () => {
    const W = await world();
    const odd = await athlete(W, "15/01/2015");
    const r = await resyncBirthDatesFor(W.tenantId, {
      dryRun: false,
      read: peopleSays({ [odd]: "2015-01-15" }),
    });
    expect(r).toEqual({ empty: 0, filled: 0, leftEmpty: 0 });
    expect(await dobOf(W, odd)).toBe("15/01/2015");
  });

  it("people missing the birth date: left empty, counted, nothing audited, a rerun the same", async () => {
    const W = await world();
    const unknownToPeople = await athlete(W, "");
    const emptyInPeople = await athlete(W, "");
    const unreadableInPeople = await athlete(W, "");
    const read = peopleSays({ [emptyInPeople]: "", [unreadableInPeople]: "2015-13-45" });
    const spy = vi.spyOn(auditRecorded, "publish");

    for (let run = 0; run < 2; run++)
      expect(await resyncBirthDatesFor(W.tenantId, { dryRun: false, read })).toEqual({
        empty: 3,
        filled: 0,
        leftEmpty: 3,
      });
    for (const id of [unknownToPeople, emptyInPeople, unreadableInPeople])
      expect(await dobOf(W, id)).toBe("");
    expect(resyncLines(spy)).toHaveLength(0);
  });

  it("a dry run reports the count and writes nothing", async () => {
    const W = await world();
    const a = await athlete(W, "");
    const b = await athlete(W, "");
    const read = peopleSays({ [a]: "2013-09-09" });
    const spy = vi.spyOn(auditRecorded, "publish");

    expect(await runDobResync({ dryRun: true, tenantIds: [W.tenantId] }, read)).toEqual({
      dryRun: true,
      academies: 1,
      empty: 2,
      filled: 1,
      leftEmpty: 1,
      failed: 0,
    });
    expect(await dobOf(W, a)).toBe("");
    expect(await dobOf(W, b)).toBe("");
    expect(resyncLines(spy)).toHaveLength(0);

    expect(await runDobResync({ dryRun: false, tenantIds: [W.tenantId] }, read)).toMatchObject({
      empty: 2,
      filled: 1,
      leftEmpty: 1,
    });
    expect(await dobOf(W, a)).toBe("2013-09-09");
    expect(await dobOf(W, b)).toBe("");
  });

  it("skips an archived athlete (not counted, not filled)", async () => {
    const W = await world();
    const gone = await athlete(W, "", "archived");
    const r = await resyncBirthDatesFor(W.tenantId, {
      dryRun: false,
      read: peopleSays({ [gone]: "2011-11-11" }),
    });
    expect(r).toEqual({ empty: 0, filled: 0, leftEmpty: 0 });
    expect(await dobOf(W, gone)).toBe("");
  });

  it("is tenant-scoped: a run for one academy never writes another's athlete", async () => {
    const A = await world();
    const B = await world();
    const inA = await athlete(A, "");
    const inB = await athlete(B, "");
    // people's answer names both; only A's own empty copies are read and written.
    const read = peopleSays({ [inA]: "2014-04-04", [inB]: "2014-05-05" });

    expect(await runDobResync({ dryRun: false, tenantIds: [A.tenantId] }, read)).toMatchObject({
      academies: 1,
      empty: 1,
      filled: 1,
      failed: 0,
    });
    expect(await dobOf(A, inA)).toBe("2014-04-04");
    expect(await dobOf(B, inB)).toBe("");
  });

  it("the internal endpoint asks people and counts an athlete people does not know (dry run)", async () => {
    const W = await world();
    const onlyHere = await athlete(W, "");
    expect(await safety.athleteBirthDateResync({ dryRun: true, tenantIds: [W.tenantId] })).toEqual({
      dryRun: true,
      academies: 1,
      empty: 1,
      filled: 0,
      leftEmpty: 1,
      failed: 0,
    });
    expect(await dobOf(W, onlyHere)).toBe("");
  });
});
