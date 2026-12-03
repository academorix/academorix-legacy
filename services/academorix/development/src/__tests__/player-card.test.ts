import { beforeAll, describe, expect, it } from "vitest";
import { development } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { code, devWorld, seedGuardian, type DevWorld } from "./test-world";

let W: DevWorld;

beforeAll(async () => {
  W = await devWorld("pcard");
});

describe("player card settings", () => {
  it("any member reads them; only settings.tenant.edit changes them (validated)", async () => {
    const before = await development.playerCardSettings({ authData: W.coach });
    expect(before).toEqual({ settings: { hideNumbersUnderAge: null }, canManage: false });
    expect(
      await code(
        development.savePlayerCardSettings(
          { idempotencyKey: idem(), settings: { hideNumbersUnderAge: 10 } },
          { authData: W.coach },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        development.savePlayerCardSettings(
          { idempotencyKey: idem(), settings: { hideNumbersUnderAge: 3 } },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const saved = await development.savePlayerCardSettings(
      { idempotencyKey: idem(), settings: { hideNumbersUnderAge: 10 } },
      { authData: W.owner },
    );
    expect(saved).toEqual({ settings: { hideNumbersUnderAge: 10 }, canManage: true });
    expect((await development.playerCardSettings({ authData: W.guardian })).settings).toEqual({
      hideNumbersUnderAge: 10,
    });
    // Goals' junior privacy reads the same value; the goal limit is untouched.
    expect((await development.goalSettings({ authData: W.owner })).goalLimit).toBeGreaterThan(0);
  });
});

describe("player card extras", () => {
  it("decides numbersHidden from the athlete's age and applies photo consent", async () => {
    const kid = W.u10.athletes[1]!; // consented, born 2017 → under 10
    const x = await development.playerCardExtras({ athleteId: kid }, { authData: W.coach });
    expect(x.numbersHidden).toBe(true);
    expect(x.hideNumbersUnderAge).toBe(10);
    expect(x.photoConsent).toBe(true);
    expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
    expect(x.avatarFileId).toBeNull();
    expect(x.can).toEqual({ awardSpecial: true, setPhoto: true, makeAvatar: true });
  });

  it("special cards: the athlete's coaches award them; families can't", async () => {
    const kid = W.u10.athletes[1]!;
    expect(
      await code(
        development.awardSpecialCard(
          {
            idempotencyKey: idem(),
            athleteId: kid,
            sportKey: "football",
            kind: "player_of_match",
            title: null,
          },
          { authData: W.coach },
        ),
      ),
    ).toBe("invalid_argument"); // player of the match needs its match
    expect(
      await code(
        development.awardSpecialCard(
          {
            idempotencyKey: idem(),
            athleteId: kid,
            sportKey: "football",
            kind: "most_improved",
            title: null,
          },
          { authData: W.otherCoach },
        ),
      ),
    ).toBe("not_found"); // another team's coach: not his athlete
    const key = idem();
    const s = await development.awardSpecialCard(
      {
        idempotencyKey: key,
        athleteId: kid,
        sportKey: "football",
        kind: "player_of_match",
        title: "vs Al Riffa U10",
      },
      { authData: W.coach },
    );
    expect(s).toMatchObject({ kind: "player_of_match", label: "Player of the Match" });
    expect(s.id.startsWith("spc_")).toBe(true);
    // Idempotent: the same key returns the same card.
    const again = await development.awardSpecialCard(
      {
        idempotencyKey: key,
        athleteId: kid,
        sportKey: "football",
        kind: "player_of_match",
        title: "vs Al Riffa U10",
      },
      { authData: W.coach },
    );
    expect(again.id).toBe(s.id);
    const x = await development.playerCardExtras({ athleteId: kid }, { authData: W.otherGuardian });
    expect(x.specials.map((c) => c.id)).toEqual([s.id]);
    expect(x.can.awardSpecial).toBe(false);
  });

  it("photo: a guardian sets it with consent; without consent it is refused / silhouette", async () => {
    const kid = W.u10.athletes[1]!;
    const x = await development.setCardPhoto(
      {
        idempotencyKey: idem(),
        athleteId: kid,
        photoUri: "files/fil_photo",
        cutoutUri: "files/fil_cutout",
      },
      { authData: W.otherGuardian },
    );
    expect(x.portrait).toEqual({ kind: "cutout", uri: "files/fil_cutout" });
    // A web or data URL is not a stored reference: a child's photo never points off-platform.
    for (const photoUri of ["https://evil.example/x.png", "data:image/png;base64,AA"])
      expect(
        await code(
          development.setCardPhoto(
            { idempotencyKey: idem(), athleteId: kid, photoUri, cutoutUri: null },
            { authData: W.otherGuardian },
          ),
        ),
      ).toBe("invalid_argument");

    const noConsent = W.u10.athletes[0]!;
    const y = await development.playerCardExtras(
      { athleteId: noConsent },
      { authData: W.guardian },
    );
    expect(y.portrait).toEqual({ kind: "silhouette", reason: "no_consent" });
    expect(y.can.setPhoto).toBe(false);
    expect(
      await code(
        development.setCardPhoto(
          { idempotencyKey: idem(), athleteId: noConsent, photoUri: "files/x", cutoutUri: null },
          { authData: W.guardian },
        ),
      ),
    ).toBe("failed_precondition");
    // Another family's child is a miss, not a denial.
    expect(
      await code(development.playerCardExtras({ athleteId: kid }, { authData: W.guardian })),
    ).toBe("not_found");
  });
});

// Ported from the retired fixture adapter's player-card tests (cases the tests above don't pin).
describe("player card: older athletes, consent withdrawal, the athlete's own photo", () => {
  it("an athlete above the age shows numbers and can't change their own card photo", async () => {
    const self = W.u12.athletes[1]!; // 15, older than the hide-numbers age
    const x = await development.playerCardExtras({ athleteId: self }, { authData: W.athleteSelf });
    expect(x.numbersHidden).toBe(false);
    expect(
      await code(
        development.setCardPhoto(
          { idempotencyKey: idem(), athleteId: self, photoUri: "files/fil_me", cutoutUri: null },
          { authData: W.athleteSelf },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("withdrawing photo consent hides a stored photo", async () => {
    const kid = W.u10.athletes[2]!;
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: kid, photoUri: "files/fil_p2", cutoutUri: null },
      { authData: W.coach },
    );
    // The guardians' latest decision arrives from people (athlete-updated).
    await development.syncAthlete({
      tenantId: W.tenantId,
      athlete: {
        id: kid,
        firstName: "Kid2",
        lastName: "Family2",
        dateOfBirth: "2017-03-01",
        gender: "male",
        photoConsent: false,
      },
    });
    const x = await development.playerCardExtras({ athleteId: kid }, { authData: W.coach });
    expect(x.photoConsent).toBe(false);
    expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_consent" });
    expect(x.can.setPhoto).toBe(false);
  });
});

// ACA-3979: a realistic photo or cut-out of a child is served only to the athlete's own coaches
// and guardians. Everyone else who may see the athlete gets no ref and falls back to the
// stylised avatar or initials; other families and other teams' coaches get not_found.
describe("player card photo: only the athlete's coaches and guardians receive it", () => {
  it("serves the photo to the coach, head coach and guardian; null to everyone else", async () => {
    const kid = W.u10.athletes[3]!; // consented, no photo set by the other tests
    const parent = authAs({
      tenantID: W.tenantId,
      grants: [grant("guardian", W.rootPath)],
      name: "Mona Parent",
    });
    await seedGuardian({
      tenantId: W.tenantId,
      userId: parent.userID,
      athleteId: kid,
      linked: true,
    });
    const frontDesk = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.branchPath)],
      name: "Hala Desk",
    });
    const admin = authAs({
      tenantID: W.tenantId,
      grants: [grant("admin", W.rootPath)],
      name: "Rana Admin",
    });
    // Sees the athlete and holds `playercard.assess` over the branch, unconditionally, but has
    // no coaching link to the team: authority over the academy is not coaching the athlete.
    const assessor = authAs({
      tenantID: W.tenantId,
      grants: [
        grant("branch_manager", W.branchPath),
        { ...grant("x", W.branchPath), role: null, permission: "playercard.assess" },
      ],
      name: "Yousef Assessor",
    });
    await development.setCardPhoto(
      {
        idempotencyKey: idem(),
        athleteId: kid,
        photoUri: "files/fil_aca3979_photo",
        cutoutUri: "files/fil_aca3979_cutout",
      },
      { authData: W.coach },
    );

    // The athlete's own coaches and guardian get the cut-out.
    for (const authData of [W.coach, W.headCoach, parent]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.portrait).toEqual({ kind: "cutout", uri: "files/fil_aca3979_cutout" });
    }

    // Everyone who may see the athlete but doesn't coach them, owner and admin included (their
    // `*` reaches playercard.assess on every team, which is not a coaching link): no photo ref
    // anywhere on the wire, and they can't set the photo either.
    for (const authData of [W.owner, admin, assessor, W.branchManager, frontDesk]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.photoConsent).toBe(true);
      expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
      expect(x.can.setPhoto).toBe(false);
      expect(JSON.stringify(x)).not.toContain("fil_aca3979");
    }

    // Another team's coach and another family: a miss, not a denial (no existence leak).
    for (const authData of [W.otherCoach, W.guardian])
      expect(await code(development.playerCardExtras({ athleteId: kid }, { authData }))).toBe(
        "not_found",
      );
  });
});
