import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { athleteAvatarEditor } from "../actions/athlete-avatar.action";
import { AthleteRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * An athlete's character avatar (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): the athlete's own guardians
 * and the athlete themself may change it; another family, a coach and staff may not; another
 * academy cannot even find the athlete; only allow-listed preset ids are stored; every read
 * model that carries the athlete carries the avatar; who chose it and when is recorded with each
 * choice and cleared by a reset (ACA-3346).
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "unknown",
  );

describe("athleteAvatarEditor", () => {
  const v = (childIds: string[], selfAthleteId: string | null = null) => ({
    childIds: new Set(childIds),
    selfAthleteId,
  });

  it("lets the athlete's guardian and the athlete themself edit, nobody else", () => {
    expect(athleteAvatarEditor(v(["ath_1"]), "ath_1")).toBe("guardian");
    expect(athleteAvatarEditor(v([], "ath_1"), "ath_1")).toBe("self");
    // Another family's guardian, an athlete looking at a teammate, a coach or staff.
    expect(athleteAvatarEditor(v(["ath_2"]), "ath_1")).toBeNull();
    expect(athleteAvatarEditor(v([], "ath_2"), "ath_1")).toBeNull();
    expect(athleteAvatarEditor(v([]), "ath_1")).toBeNull();
  });
});

describe("PATCH /people/athletes/:id/avatar", () => {
  let A: TestWorld;
  let B: TestWorld;

  const email = () => `ava.${letters(8)}@example.com`;
  /** A child on U10 with one claimed guardian. */
  const child = async () => {
    const r = await people.createAthlete(
      draft(A.teams.u10.id, {
        guardians: [
          { firstName: "Mona", lastName: "Nasser", email: email(), relationship: "mother" },
        ],
        documents: [],
      }) as never,
      { authData: A.frontDesk },
    );
    const guardianId = r.guardians[0]!.userId;
    await A.claim(guardianId);
    return { athleteId: r.athlete.id, guardianId, guardian: A.guardianAuth(guardianId) };
  };
  const save = (id: string, avatar: unknown, authData: unknown) =>
    people.saveAthleteAvatar(
      { idempotencyKey: idem(), id, avatar: avatar as never },
      {
        authData: authData as never,
      },
    );

  beforeAll(async () => {
    A = await buildTestWorld("av");
    B = await buildTestWorld("aw");
  });

  it("a guardian sets it, and it shows on the profile, the roster and the family view", async () => {
    const c = await child();
    const r = await save(c.athleteId, { style: "flat", hair: "braids" }, c.guardian);
    expect(r.avatar).toMatchObject({ style: "flat", hair: "braids", extras: [] });
    const profile = await people.athleteProfile({ id: c.athleteId }, { authData: c.guardian });
    expect(profile.athlete.avatar).toEqual(r.avatar);
    const fam = await people.family({ authData: c.guardian });
    expect(fam.children.find((x) => x.athlete.id === c.athleteId)?.athlete.avatar).toEqual(
      r.avatar,
    );
    const list = await people.listAthletes({}, { authData: A.owner });
    expect(list.items.find((x) => x.athlete.id === c.athleteId)?.athlete.avatar).toEqual(r.avatar);
    await save(c.athleteId, null, c.guardian);
    expect(
      (await people.athleteProfile({ id: c.athleteId }, { authData: c.guardian })).athlete.avatar,
    ).toBeNull();
  });

  it("another family cannot find it; a coach and staff may not change it", async () => {
    const mine = await child();
    const theirs = await child();
    expect(await code(save(mine.athleteId, { hair: "bob" }, theirs.guardian))).toBe("not_found");
    expect(await code(save(mine.athleteId, { hair: "bob" }, A.coach))).toBe("permission_denied");
    expect(await code(save(mine.athleteId, { hair: "bob" }, A.owner))).toBe("permission_denied");
  });

  it("another academy cannot find it (tenant isolation)", async () => {
    const c = await child();
    expect(await code(save(c.athleteId, { hair: "bob" }, B.owner))).toBe("not_found");
    const orm = await getOrm();
    const seen = await withTenant(orm, { ...B.owner, tenantID: B.tenantId } as never, (em) =>
      em.findOne(AthleteRow, { id: c.athleteId as never }, { filters: { scope: false } }),
    );
    expect(seen).toBeNull();
  });

  it("stores only allow-listed preset ids, and nothing on a refusal", async () => {
    const c = await child();
    await save(c.athleteId, { hair: "afro" }, c.guardian);
    for (const bad of [
      { hair: "mohawk" },
      { photo: "https://example.com/kid.png" },
      { extras: ["beard-full"] },
      { extras: ["glasses-round"] },
      { name: "Sara" },
      "f01",
    ])
      expect(await code(save(c.athleteId, bad, c.guardian)), JSON.stringify(bad)).toBe(
        "invalid_argument",
      );
    const row = await withTenant(
      await getOrm(),
      { ...A.owner, tenantID: A.tenantId } as never,
      (em) => em.findOne(AthleteRow, { id: c.athleteId as never }, { filters: { scope: false } }),
    );
    expect(row?.avatar).toMatchObject({ hair: "afro" });
    expect(fromPublicId("athlete", c.athleteId)).toBeTruthy();
  });

  it("a guardian picks a ready-made character: stored, shown everywhere, and only a listed id", async () => {
    const c = await child();
    const r = await save(c.athleteId, { character: "salma" }, c.guardian);
    expect(r.avatar).toMatchObject({ character: "salma", extras: [] });
    const profile = await people.athleteProfile({ id: c.athleteId }, { authData: c.guardian });
    expect(profile.athlete.avatar).toEqual(r.avatar);
    const fam = await people.family({ authData: c.guardian });
    expect(fam.children.find((x) => x.athlete.id === c.athleteId)?.athlete.avatar).toEqual(
      r.avatar,
    );
    const list = await people.listAthletes({}, { authData: A.owner });
    expect(list.items.find((x) => x.athlete.id === c.athleteId)?.athlete.avatar).toEqual(r.avatar);
    for (const bad of [{ character: "nobody" }, { character: "char-lib-salma" }, { character: 7 }])
      expect(await code(save(c.athleteId, bad, c.guardian)), JSON.stringify(bad)).toBe(
        "invalid_argument",
      );
    // staff still may not change it; the stored choice is untouched by the refusals
    expect(await code(save(c.athleteId, { character: "omar" }, A.coach))).toBe("permission_denied");
    const again = await people.athleteProfile({ id: c.athleteId }, { authData: c.guardian });
    expect(again.athlete.avatar).toMatchObject({ character: "salma" });
    // picking again replaces it; a reset clears it
    expect((await save(c.athleteId, { character: "omar" }, c.guardian)).avatar).toMatchObject({
      character: "omar",
    });
    await save(c.athleteId, null, c.guardian);
    expect(
      (await people.athleteProfile({ id: c.athleteId }, { authData: c.guardian })).athlete.avatar,
    ).toBeNull();
  });

  it("records who chose the character and when, keeps it on a refusal, and a reset clears both", async () => {
    const c = await child();
    const row = async () =>
      withTenant(await getOrm(), { ...A.owner, tenantID: A.tenantId } as never, (em) =>
        em.findOne(AthleteRow, { id: c.athleteId as never }, { filters: { scope: false } }),
      );
    // nothing chosen yet: no chooser, no date, no character line on the record
    const fresh = await row();
    expect(fresh?.avatarChosenByUserId ?? null).toBeNull();
    expect(fresh?.avatarChosenAt ?? null).toBeNull();
    expect(
      (await people.getAthlete({ id: c.athleteId }, { authData: A.owner })).characterChoice,
    ).toBeNull();

    const before = Date.now();
    await save(c.athleteId, { character: "salma" }, c.guardian);
    const after = Date.now();
    const saved = await row();
    expect(saved?.avatarChosenByUserId).toBe(c.guardianId);
    const at = saved?.avatarChosenAt;
    expect(at).toBeInstanceOf(Date);
    expect(at!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(at!.getTime()).toBeLessThanOrEqual(after + 1000);
    // the staff record names the guardian from people's own guardian record, with the date
    const detail = await people.getAthlete({ id: c.athleteId }, { authData: A.owner });
    expect(detail.characterChoice).toEqual({ byName: "Mona Nasser", at: at!.toISOString() });

    // a refused change (staff may not choose) leaves the chooser and the date as they were
    expect(await code(save(c.athleteId, { character: "omar" }, A.owner))).toBe("permission_denied");
    const kept = await row();
    expect(kept?.avatarChosenByUserId).toBe(c.guardianId);
    expect(kept?.avatarChosenAt?.toISOString()).toBe(at!.toISOString());

    // back to the default character: both cleared together, and no character line
    await save(c.athleteId, null, c.guardian);
    const reset = await row();
    expect(reset?.avatar ?? null).toBeNull();
    expect(reset?.avatarChosenByUserId ?? null).toBeNull();
    expect(reset?.avatarChosenAt ?? null).toBeNull();
    expect(
      (await people.getAthlete({ id: c.athleteId }, { authData: A.owner })).characterChoice,
    ).toBeNull();
  });
});
