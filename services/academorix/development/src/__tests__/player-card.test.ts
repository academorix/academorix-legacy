import { beforeAll, describe, expect, it, vi } from "vitest";
import { development } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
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

// ACA-3979 (CTO 3 Dec): a realistic photo or cut-out is READ only by the athlete themself, their
// guardians and the coaches assigned to one of their teams. Owner and admin may WRITE it (set the
// photo, make the stylised avatar) but still read null. Everyone else who may see the athlete
// gets no ref and falls back to the stylised avatar or initials; other families, other athletes
// and other teams' coaches get not_found.
describe("player card photo: read by the athlete, guardians and assigned coaches only", () => {
  const as = (role: string, path: string, name: string, conditions: string[] = []) =>
    authAs({ tenantID: W.tenantId, grants: [{ ...grant(role, path), conditions }], name });

  it("serves the photo to the assigned coach, head coach and guardian; null to everyone else", async () => {
    const kid = W.u10.athletes[3]!; // consented, no photo set by the other tests
    const parent = as("guardian", W.rootPath, "Mona Parent");
    await seedGuardian({
      tenantId: W.tenantId,
      userId: parent.userID,
      athleteId: kid,
      linked: true,
    });
    const frontDesk = as("front_desk", W.branchPath, "Hala Desk");
    const admin = as("admin", W.rootPath, "Rana Admin");
    // A coach grant that covers the team without being an assignment to it.
    const rootCoach = as("coach", W.rootPath, "Rashid Root Coach");
    const branchCoach = as("head_coach", W.branchPath, "Badr Branch Coach");
    // "Admin, own teams": authority with a condition, neither a coach nor a full admin.
    const ownTeamsAdmin = as("admin", W.rootPath, "Dana Own-teams Admin", ["own-teams"]);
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

    // The athlete's assigned coaches and guardian get the cut-out and may change it.
    for (const authData of [W.coach, W.headCoach, parent]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.portrait).toEqual({ kind: "cutout", uri: "files/fil_aca3979_cutout" });
      expect(x.can.setPhoto).toBe(true);
    }

    // Owner and admin may write (below) but never read the realistic photo.
    for (const authData of [W.owner, admin]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
      expect(x.can).toMatchObject({ setPhoto: true, makeAvatar: true });
      expect(JSON.stringify(x)).not.toContain("fil_aca3979");
    }

    // Everyone else who may see the athlete but isn't assigned to coach them: no photo ref
    // anywhere on the wire, and they can't set the photo either. Fails closed.
    for (const authData of [
      rootCoach,
      branchCoach,
      ownTeamsAdmin,
      assessor,
      W.branchManager,
      frontDesk,
    ]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.photoConsent).toBe(true);
      expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
      expect(x.can).toMatchObject({ setPhoto: false, makeAvatar: false });
      expect(JSON.stringify(x)).not.toContain("fil_aca3979");
      expect(
        await code(
          development.setCardPhoto(
            { idempotencyKey: idem(), athleteId: kid, photoUri: "files/fil_x", cutoutUri: null },
            { authData },
          ),
        ),
      ).toBe("permission_denied");
    }

    // Another team's coach and another family: a miss, not a denial (no existence leak).
    for (const authData of [W.otherCoach, W.guardian])
      expect(await code(development.playerCardExtras({ athleteId: kid }, { authData }))).toBe(
        "not_found",
      );
  });

  it("the athlete themself sees their own photo; another athlete's login does not", async () => {
    const self = W.u12.athletes[1]!; // 15, own login (W.athleteSelf), consented
    await development.setCardPhoto(
      {
        idempotencyKey: idem(),
        athleteId: self,
        photoUri: "files/fil_aca3979_me",
        cutoutUri: null,
      },
      { authData: W.otherCoach }, // the U12 coach
    );
    const mine = await development.playerCardExtras(
      { athleteId: self },
      { authData: W.athleteSelf },
    );
    expect(mine.portrait).toEqual({ kind: "photo", uri: "files/fil_aca3979_me" });
    expect(mine.can.setPhoto).toBe(false); // reading is not writing

    // A teammate with their own login: someone else's card is a miss, never their photo.
    const mate = authAs({
      tenantID: W.tenantId,
      grants: [grant("athlete", W.rootPath)],
      name: "Mate Self",
    });
    await development.syncAthlete({
      tenantId: W.tenantId,
      athlete: {
        id: W.u12.athletes[2]!,
        firstName: "Kid2",
        lastName: "Family2",
        dateOfBirth: `${new Date().getUTCFullYear() - 16}-02-01`,
        selfUserId: mate.userID,
      },
    });
    expect(await code(development.playerCardExtras({ athleteId: self }, { authData: mate }))).toBe(
      "not_found",
    );
    const own = await development.playerCardExtras(
      { athleteId: W.u12.athletes[2]! },
      { authData: mate },
    );
    expect(JSON.stringify(own)).not.toContain("fil_aca3979_me");
  });

  it("owner and admin: write-only, consent-checked and audited by ids", async () => {
    const kid = W.u10.athletes[0]!; // no photo consent
    const consented = W.swim.athletes[1]!;
    const admin = as("admin", W.rootPath, "Rami Admin");
    const audits = vi.spyOn(auditRecorded, "publish");
    try {
      // Without photo consent a new photo is refused for them too.
      expect(
        await code(
          development.setCardPhoto(
            { idempotencyKey: idem(), athleteId: kid, photoUri: "files/fil_o1", cutoutUri: null },
            { authData: W.owner },
          ),
        ),
      ).toBe("failed_precondition");

      for (const [authData, ref] of [
        [W.owner, "files/fil_aca3979_owner"],
        [admin, "files/fil_aca3979_admin"],
      ] as const) {
        const before = audits.mock.calls.length;
        const x = await development.setCardPhoto(
          { idempotencyKey: idem(), athleteId: consented, photoUri: ref, cutoutUri: null },
          { authData },
        );
        // Their reply and their reads never carry the realistic photo.
        expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
        expect(JSON.stringify(x)).not.toContain("fil_aca3979");
        const read = await development.playerCardExtras({ athleteId: consented }, { authData });
        expect(JSON.stringify(read)).not.toContain("fil_aca3979");
        // The audit line: ids only, no ref, no name.
        const lines = audits.mock.calls
          .slice(before)
          .map(([m]) => m)
          .filter((m) => m.action === "card_photo.set" && m.target.id === consented);
        expect(lines).toHaveLength(1);
        expect(lines[0]!.target).toMatchObject({ type: "athlete", id: consented, label: null });
        expect(lines[0]!.actor.userId).toBe(authData.userID);
        expect(JSON.stringify(lines[0])).not.toContain("fil_aca3979");
        expect(JSON.stringify(lines[0])).not.toContain("Family1");
      }

      // The swim coach (assigned) reads what the admin set.
      const swimCoach = as("coach", W.swim.path, "Sami Swim Coach");
      const seen = await development.playerCardExtras(
        { athleteId: consented },
        { authData: swimCoach },
      );
      expect(seen.portrait).toEqual({ kind: "photo", uri: "files/fil_aca3979_admin" });
    } finally {
      audits.mockRestore();
    }
  });
});
