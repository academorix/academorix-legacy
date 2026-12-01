import { randomUUID } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { onAccountMerged } from "../actions/account-merge";
import { PEOPLE_MERGE_MOVES } from "../actions/account-merge-moves";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * ACA-2777: account B merged into account A reaches people. B's guardian links become A's (a child
 * only B guarded is now A's; where both guarded the same child one link stays, A's, with the best of
 * both); B's guardian record goes where A has one; an athlete's own login moves; another family and
 * another academy are untouched; a redelivery changes nothing.
 */

let W: TestWorld;
let Other: TestWorld;
const tag = () => Math.random().toString(36).slice(2, 8);
const emailA = `mga.${tag()}@example.com`;
const emailB = `mgb.${tag()}@example.com`;
const emailX = `mgx.${tag()}@example.com`;
let userA = "";
let userB = "";
let userX = "";
let shared = "";
let onlyB = "";
let otherFamily = "";
let otherAcademyChild = "";

type NewAthlete = Parameters<typeof people.createAthlete>[0];
type NewGuardian = NonNullable<NewAthlete["guardians"]>[number];

const guardianInput = (e: string, first: string): NewGuardian => ({
  firstName: first,
  lastName: "Haddad",
  email: e,
  phone: "+971 50 123 4567",
  relationship: "mother",
  consents: { photo: true, medical: true },
  communication: { channels: ["email"], language: "en" },
});

/** A new athlete in `teamId` with these guardians (a typed request, no documents). */
const athleteWith = (teamId: string, guardians: NewGuardian[]): NewAthlete => ({
  idempotencyKey: idem(),
  athlete: {
    firstName: "Tariq",
    lastName: `Merge${letters()}`,
    dateOfBirth: "2017-03-02",
    gender: "male",
  },
  guardians,
  documents: [],
  enrollment: { teamId, jerseyNumber: null },
  membership: null,
});

const q = async <T>(w: TestWorld, sql: string, params: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.execute<T[]>(sql, params));
const linksOf = (w: TestWorld, athleteId: string) =>
  q<{ user_id: string; is_primary: boolean; can_pick_up: boolean }>(
    w,
    `SELECT user_id::text AS user_id, is_primary, can_pick_up FROM guardian_links
      WHERE athlete_id = ?::uuid ORDER BY user_id`,
    [fromPublicId("athlete", athleteId)],
  );
const guardianRows = (w: TestWorld, userId: string) =>
  q<{ email: string }>(w, `SELECT email FROM guardians WHERE user_id = ?::uuid`, [
    fromPublicId("user", userId),
  ]);
const uuidOf = (userId: string) => fromPublicId("user", userId);
const msg = (over: Partial<Parameters<typeof onAccountMerged>[0]> = {}) => ({
  version: 1 as const,
  mergeId: randomUUID(),
  keptUserId: userA,
  mergedUserId: userB,
  tenantIds: [W.tenantId],
  mergedAt: new Date().toISOString(),
  ...over,
});

beforeAll(async () => {
  W = await buildTestWorld("mrga");
  Other = await buildTestWorld("mrgb");
  // A child both accounts guard: B is the primary contact, A is not.
  const both = await people.createAthlete(
    athleteWith(W.teams.u10.id, [guardianInput(emailB, "Rana"), guardianInput(emailA, "Rana")]),
    { authData: W.frontDesk },
  );
  shared = both.athlete.id;
  userB = both.guardians.find((g) => g.user.email === emailB)?.user.id ?? "";
  userA = both.guardians.find((g) => g.user.email === emailA)?.user.id ?? "";
  // A child only B guards.
  onlyB = (
    await people.createAthlete(athleteWith(W.teams.u10.id, [guardianInput(emailB, "Rana")]), {
      authData: W.frontDesk,
    })
  ).athlete.id;
  // Another family in the same academy, and B's child in another academy the message does not name
  // (people finds it itself).
  const x = await people.createAthlete(
    athleteWith(W.teams.u10.id, [guardianInput(emailX, "Sami")]),
    { authData: W.frontDesk },
  );
  otherFamily = x.athlete.id;
  userX = x.guardians[0]?.user.id ?? "";
  otherAcademyChild = (
    await people.createAthlete(athleteWith(Other.teams.u10.id, [guardianInput(emailB, "Rana")]), {
      authData: Other.frontDesk,
    })
  ).athlete.id;
});

describe("people: account merged", () => {
  it("sets up two accounts and three academies' records", () => {
    expect(userA).not.toBe("");
    expect(userB).not.toBe("");
    expect(userA).not.toBe(userB);
  });

  it("moves B's guardian links and records to A, combining a shared child's link", async () => {
    const before = await linksOf(W, shared);
    expect(before.find((l) => l.user_id === uuidOf(userB))?.is_primary).toBe(true);
    const otherBefore = await linksOf(W, otherFamily);

    const r = await onAccountMerged(msg());
    expect(r.tenants).toBe(2);

    const sharedAfter = await linksOf(W, shared);
    expect(sharedAfter.map((l) => l.user_id)).toEqual([uuidOf(userA)]);
    expect(sharedAfter[0]?.is_primary).toBe(true);
    expect((await linksOf(W, onlyB)).map((l) => l.user_id)).toEqual([uuidOf(userA)]);
    expect((await linksOf(Other, otherAcademyChild)).map((l) => l.user_id)).toEqual([
      uuidOf(userA),
    ]);
    expect(await guardianRows(W, userB)).toEqual([]);
    expect((await guardianRows(W, userA)).length).toBe(1);
    // The other family is untouched.
    expect(await linksOf(W, otherFamily)).toEqual(otherBefore);
    expect((await guardianRows(W, userX)).length).toBe(1);
  });

  it("a redelivery changes nothing", async () => {
    const again = await onAccountMerged(msg());
    expect(again).toEqual({ tenants: 0, rows: 0 });
  });

  it("moves an athlete's own login and drops a link that would make A their own guardian", async () => {
    const self = await people.createAthlete(
      athleteWith(W.teams.swim.id, [guardianInput(emailA, "Rana")]),
      { authData: W.frontDesk },
    );
    const second = `mgc.${tag()}@example.com`;
    const c = await people.createAthlete(
      athleteWith(W.teams.u10.id, [guardianInput(second, "Lina")]),
      { authData: W.frontDesk },
    );
    const userC = c.guardians[0]?.user.id ?? "";
    await q(W, `UPDATE athletes SET user_id = ?::uuid WHERE id = ?::uuid`, [
      uuidOf(userC),
      fromPublicId("athlete", self.athlete.id),
    ]);
    // C (the athlete's own login) is merged into A, who guarded that athlete.
    await onAccountMerged(msg({ keptUserId: userA, mergedUserId: userC }));
    const row = await q<{ user_id: string | null }>(
      W,
      `SELECT user_id::text AS user_id FROM athletes WHERE id = ?::uuid`,
      [fromPublicId("athlete", self.athlete.id)],
    );
    expect(row[0]?.user_id).toBe(uuidOf(userA));
    expect(await linksOf(W, self.athlete.id)).toEqual([]);
  });

  it("ignores a message that names no valid pair", async () => {
    expect(await onAccountMerged(msg({ mergedUserId: userA }))).toEqual({ tenants: 0, rows: 0 });
    expect(await onAccountMerged(msg({ keptUserId: "not-a-user" }))).toEqual({
      tenants: 0,
      rows: 0,
    });
  });

  it("moves only the columns its header names", () => {
    expect(PEOPLE_MERGE_MOVES.map((s) => `${s.table}.${s.column}`)).toEqual([
      "guardians.user_id",
      "guardian_links.user_id",
      "athletes.user_id",
      "athletes.payer_user_id",
      "family_invites.guardian_user_id",
      "waitlist_entries.guardian_user_id",
      "offers.guardian_user_id",
      "leads.owner_user_id",
      "leads.referred_by_user_id",
      "trial_bookings.booked_by_user_id",
      "athlete_handovers.former_guardian_ids",
      "team_refs.coach_user_ids",
    ]);
  });
});
