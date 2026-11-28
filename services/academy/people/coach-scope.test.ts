import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant } from "../../lib/testing";
import { buildTestWorld, draft, letters, type TestWorld } from "./testing";

/*
 * Coach scoping on the console athlete reads (list, page; households are editors-only): a coach sees only the
 * athletes placed on teams they hold a coach / head_coach grant on — never the academy — and a
 * coach who is also a parent (a tenant-wide guardian grant) is not widened by it. Staff keep
 * their scope. Mirrors the retired fixture adapter's coach console.
 */
describe("people · coach scoping", () => {
  let W: TestWorld;
  let onU10 = ""; // coached by W.coach
  let onU12 = ""; // same branch, another team
  let onMarina = ""; // branch 2
  let sibling = ""; // shares onU10's guardian, plays on U12
  let guardianEmail = "";
  let headCoach: AuthData;
  let coachParent: AuthData;

  const ids = (page: { items: { athlete: { id: string } }[] }) =>
    page.items.map((r) => r.athlete.id).sort();

  beforeAll(async () => {
    W = await buildTestWorld("coach");
    guardianEmail = `hana.${letters()}@example.com`;
    const shared = (teamId: string, dob: string) => {
      const body = draft(teamId, {});
      return {
        ...body,
        athlete: { ...body.athlete, dateOfBirth: dob },
        guardians: [{ ...body.guardians[0]!, email: guardianEmail }],
      };
    };
    onU10 = (
      await people.createAthlete(shared(W.teams.u10.id, "2017-03-02") as never, {
        authData: W.owner,
      })
    ).athlete.id;
    sibling = (
      await people.createAthlete(shared(W.teams.u12.id, "2015-05-05") as never, {
        authData: W.owner,
      })
    ).athlete.id;
    const u12 = draft(W.teams.u12.id);
    onU12 = (
      await people.createAthlete(
        { ...u12, athlete: { ...u12.athlete, dateOfBirth: "2015-06-06" } } as never,
        { authData: W.owner },
      )
    ).athlete.id;
    onMarina = (await people.createAthlete(draft(W.teams.u10b.id) as never, { authData: W.owner }))
      .athlete.id;
    headCoach = authAs({
      tenantID: W.tenantId,
      grants: [grant("head_coach", W.teams.u12.scopePath)],
      name: "Head Coach Huda",
    });
    coachParent = authAs({
      tenantID: W.tenantId,
      userID: W.coachUserId,
      grants: [grant("coach", W.teams.u10.scopePath), grant("guardian", W.rootPath)],
      name: "Coach Karim",
    });
  }, 120_000);

  it("a coach lists only the athletes on their teams", async () => {
    const page = await people.listAthletes({ status: "all" }, { authData: W.coach });
    expect(ids(page)).toEqual([onU10]);
    expect(page.total).toBe(1);
  });

  it("a head coach's grant scopes the same way", async () => {
    const page = await people.listAthletes({ status: "all" }, { authData: headCoach });
    expect(ids(page)).toEqual([onU12, sibling].sort());
  });

  it("a coach who is also a parent is not widened by the guardian grant", async () => {
    const page = await people.listAthletes({ status: "all" }, { authData: coachParent });
    expect(ids(page)).toEqual([onU10]);
  });

  it("a coach opens their own athletes' console page, and nobody else's", async () => {
    const d = await people.getAthlete({ id: onU10 }, { authData: W.coach });
    expect(d.athlete.id).toBe(onU10);
    expect(d.can.edit).toBe(false);
    for (const id of [onU12, onMarina, sibling])
      await expect(people.getAthlete({ id }, { authData: W.coach })).rejects.toMatchObject({
        code: "not_found",
      });
  });

  it("staff keep their scope: a branch manager sees their branch only", async () => {
    const page = await people.listAthletes({ status: "all" }, { authData: W.branchManager });
    expect(ids(page)).toEqual([onU10, onU12, sibling].sort());
  });

  it("no staff or coach grant at all is permission_denied", async () => {
    const g = W.guardianAuth(W.coachUserId);
    await expect(people.listAthletes({}, { authData: g })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(people.households({}, { authData: g })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("households group siblings by a shared guardian, paginated", async () => {
    const all = await people.households({ limit: 100 }, { authData: W.owner });
    const family = all.items.find((h) => h.children.some((c) => c.athleteId === onU10))!;
    expect(family.children.map((c) => c.athleteId).sort()).toEqual([onU10, sibling].sort());
    expect(family.guardians.map((g) => g.email)).toEqual([guardianEmail]);
    expect(family.guardians[0]!.relationships).toHaveLength(2);
    expect(family.contactPreference).toEqual({ channels: ["whatsapp", "email"], language: "ar" });
    // ACA-2584: staff no longer tick consents at registration, so nothing is given yet; paper
    // and legacy paper are counted apart from the guardian's own yes.
    expect(family.consents).toEqual({
      status: "none",
      granted: 0,
      paper: 0,
      paperLegacy: 0,
      total: 6,
    });
    expect(family.branchScopeIds).toEqual([W.branch.id]);
    expect(all.total).toBe(3);

    const first = await people.households({ limit: 1 }, { authData: W.owner });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const next = await people.households(
      { limit: 1, cursor: first.nextCursor! },
      { authData: W.owner },
    );
    expect(next.items[0]!.id).not.toBe(first.items[0]!.id);

    const branch2 = await people.households({ branchScopeId: W.branch2.id }, { authData: W.owner });
    expect(branch2.items.flatMap((h) => h.children.map((c) => c.athleteId))).toEqual([onMarina]);
  });

  // Owner decisions 2026-10-18: Families need households.view (editors and branch managers).
  it("households: coaches and finance are denied; branch managers keep their branch", async () => {
    const bm = await people.households({ limit: 100 }, { authData: W.branchManager });
    expect(bm.items.flatMap((h) => h.children.map((c) => c.athleteId)).sort()).toEqual(
      [onU10, onU12, sibling].sort(),
    );
    for (const authData of [W.coach, headCoach, W.finance])
      await expect(people.households({}, { authData })).rejects.toMatchObject({
        code: "permission_denied",
      });
    const desk = await people.households({ limit: 100 }, { authData: W.frontDesk });
    expect(desk.total).toBe(3);
  });
});
