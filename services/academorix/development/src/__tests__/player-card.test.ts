import { errorCodeOf } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { development, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { onFileUploaded } from "../../../../platform/files/src/modules/files/actions/scan.action";
import { CardPhotoRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { withdrawCardPhoto } from "../modules/development/actions/api-player-card.action";
import { onAthleteUpdated } from "../modules/development/listeners/subscriptions.listener";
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
// and other teams' coaches get not_found. The photos here are REAL uploads (`fil_` ids), so the
// signing path (files' `ownedFileUrl`) and its refusals run, and files' own download route is
// sealed for an attached card photo, its uploader included.
describe("player card photo: read by the athlete, guardians and assigned coaches only", () => {
  const as = (role: string, path: string, name: string, conditions: string[] = []) =>
    authAs({ tenantID: W.tenantId, grants: [{ ...grant(role, path), conditions }], name });

  /** A clean `card_photo` upload by `who` (the local scan runs inline). */
  async function photo(who: AuthData): Promise<string> {
    const bytes = Buffer.from("png-bytes");
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "card_photo",
        name: "card.png",
        mime: "image/png",
        sizeBytes: bytes.length,
      },
      { authData: who },
    );
    const key = `${fromPublicId("tenant", W.tenantId)}/${fromPublicId("file", up.file.id)}`;
    await careFiles.upload(key, bytes, { contentType: "image/png" });
    await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: who });
    await onFileUploaded({
      version: 1,
      dedupeKey: `x-${up.file.id}`,
      tenantId: W.tenantId,
      fileId: up.file.id,
      purpose: "card_photo",
      ownerId: null,
      mime: "image/png",
      sizeBytes: bytes.length,
      occurredAt: new Date().toISOString(),
    });
    return up.file.id;
  }

  /** No trace of these files anywhere on the wire: neither the public id nor the object key. */
  const noTrace = (x: unknown, ...fileIds: string[]) => {
    const wire = JSON.stringify(x);
    for (const id of fileIds) {
      expect(wire).not.toContain(id);
      expect(wire).not.toContain(String(fromPublicId("file", id)));
    }
  };

  /**
   * A payload served WITH the photo (ACA-3979 p6): its signed link names the stored object, as
   * every signed download does (the object key, `<tenant uuid>/<file uuid>`, is the URL's path),
   * and is the photo the caller may read. So the link may carry the object key, never the public
   * file id; and nothing else in the payload carries either. Checking the whole payload with
   * `noTrace` would flag the link itself, not a leak (the 3 reds of train 50b).
   */
  const noTraceButLink = (x: { portrait: unknown }, ...fileIds: string[]) => {
    const { uri } = x.portrait as { uri: string };
    for (const id of fileIds) expect(uri).not.toContain(id);
    noTrace({ ...x, portrait: { ...(x.portrait as object), uri: "<signed>" } }, ...fileIds);
  };

  /** files' own download route, as `authData`. */
  const download = (fileId: string, authData: AuthData) =>
    code(files.downloadUrl({ fileId }, { authData }));

  const signed = (x: { portrait: unknown }, kind: "photo" | "cutout") => {
    expect(x.portrait).toMatchObject({ kind });
    expect((x.portrait as { uri: string }).uri).toMatch(/^https?:/);
  };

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
    // Coach grants that cover the team without being an assignment to it.
    const rootCoach = as("coach", W.rootPath, "Rashid Root Coach");
    const branchCoach = as("coach", W.branchPath, "Bilal Branch Coach");
    const branchHeadCoach = as("head_coach", W.branchPath, "Badr Branch Head Coach");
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
    const pic = await photo(W.coach);
    const cut = await photo(W.coach);
    // Not attached yet: its uploader may still check it (the upload sheet's preview).
    expect(await download(pic, W.coach)).toBe("ok");
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: kid, photoUri: pic, cutoutUri: cut },
      { authData: W.coach },
    );

    // The athlete's assigned coaches and guardian get the cut-out, signed per read, and may
    // change it.
    for (const authData of [W.coach, W.headCoach, parent]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      signed(x, "cutout");
      expect(x.can.setPhoto).toBe(true);
    }

    // Owner and admin may write (below) but never read the realistic photo.
    for (const authData of [W.owner, admin]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
      expect(x.can).toMatchObject({ setPhoto: true, makeAvatar: true });
      noTrace(x, pic, cut);
    }

    // Everyone else who may see the athlete but isn't assigned to coach them (a branch or root
    // coach grant included): no photo ref anywhere on the wire, and they can't set the photo
    // either. Fails closed.
    for (const authData of [
      rootCoach,
      branchCoach,
      branchHeadCoach,
      ownTeamsAdmin,
      assessor,
      W.branchManager,
      frontDesk,
    ]) {
      const x = await development.playerCardExtras({ athleteId: kid }, { authData });
      expect(x.photoConsent).toBe(true);
      expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
      expect(x.can).toMatchObject({ setPhoto: false, makeAvatar: false });
      noTrace(x, pic, cut);
      expect(
        await code(
          development.setCardPhoto(
            { idempotencyKey: idem(), athleteId: kid, photoUri: "files/fil_x", cutoutUri: null },
            { authData },
          ),
        ),
      ).toBe("permission_denied");
    }

    // Attached, the photo and cut-out are signed only through development: files' own route
    // answers nobody, the uploading coach, the guardian and the owner / admin included.
    for (const authData of [
      W.coach,
      W.headCoach,
      parent,
      W.owner,
      admin,
      rootCoach,
      branchCoach,
      branchHeadCoach,
      frontDesk,
    ])
      for (const fileId of [pic, cut]) expect(await download(fileId, authData)).toBe("not_found");

    // Another team's coach and another family: a miss, not a denial (no existence leak).
    for (const authData of [W.otherCoach, W.guardian])
      expect(await code(development.playerCardExtras({ athleteId: kid }, { authData }))).toBe(
        "not_found",
      );
  });

  it("the athlete themself sees their own photo; another athlete's login does not", async () => {
    const self = W.u12.athletes[1]!; // 15, own login (W.athleteSelf), consented
    const mine = await photo(W.otherCoach); // the U12 coach
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: self, photoUri: mine, cutoutUri: null },
      { authData: W.otherCoach },
    );
    const x = await development.playerCardExtras({ athleteId: self }, { authData: W.athleteSelf });
    signed(x, "photo");
    noTraceButLink(x, mine); // a signed link, never the file id
    expect(x.can.setPhoto).toBe(false); // reading is not writing
    // Their own photo still never comes from files' generic route.
    expect(await download(mine, W.athleteSelf)).toBe("not_found");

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
    noTrace(own, mine);
    expect(await download(mine, mate)).toBe("not_found");
  });

  it("an adult athlete (18+) with no guardians sees their own photo", async () => {
    // The world links no guardian to this athlete; as an adult they consent for themselves.
    const adultId = W.u12.athletes[0]!;
    const adult = authAs({
      tenantID: W.tenantId,
      grants: [grant("athlete", W.rootPath)],
      name: "Adult Self",
    });
    await development.syncAthlete({
      tenantId: W.tenantId,
      athlete: {
        id: adultId,
        firstName: "LaylaU12",
        lastName: "Family0",
        dateOfBirth: `${new Date().getUTCFullYear() - 20}-01-15`,
        gender: "female",
        photoConsent: true,
        selfUserId: adult.userID,
      },
    });
    const pic = await photo(W.otherCoach);
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: adultId, photoUri: pic, cutoutUri: null },
      { authData: W.otherCoach },
    );
    const x = await development.playerCardExtras({ athleteId: adultId }, { authData: adult });
    signed(x, "photo");
    noTraceButLink(x, pic);
    expect(x.can).toMatchObject({ setPhoto: false, makeAvatar: false });
    expect(await download(pic, adult)).toBe("not_found");
  });

  it("owner and admin: write-only, consent-checked, audited by ids, never read back via files", async () => {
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

      let last = "";
      for (const authData of [W.owner, admin]) {
        const pic = await photo(authData);
        const before = audits.mock.calls.length;
        const x = await development.setCardPhoto(
          { idempotencyKey: idem(), athleteId: consented, photoUri: pic, cutoutUri: null },
          { authData },
        );
        // Their reply and their reads never carry the realistic photo.
        expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
        noTrace(x, pic);
        const read = await development.playerCardExtras({ athleteId: consented }, { authData });
        noTrace(read, pic);
        // The uploader they are does not reopen it through files once it is on the card.
        expect(await download(pic, authData)).toBe("not_found");
        // The audit line: ids only, no ref, no name.
        const lines = audits.mock.calls
          .slice(before)
          .map(([m]) => m)
          .filter((m) => m.action === "card_photo.set" && m.target.id === consented);
        expect(lines).toHaveLength(1);
        expect(lines[0]!.target).toMatchObject({ type: "athlete", id: consented, label: null });
        expect(lines[0]!.actor.userId).toBe(authData.userID);
        noTrace(lines[0], pic);
        expect(JSON.stringify(lines[0])).not.toContain("Family1");
        last = pic;
      }

      // The swim coach (assigned) reads what the admin set, signed through development.
      const swimCoach = as("coach", W.swim.path, "Sami Swim Coach");
      const seen = await development.playerCardExtras(
        { athleteId: consented },
        { authData: swimCoach },
      );
      signed(seen, "photo");
      noTraceButLink(seen, last);
    } finally {
      audits.mockRestore();
    }
  });

  it("a coach who left the team, and a withdrawn consent: the photo is gone for good", async () => {
    const kid = W.u10.athletes[1]!; // consented; guardian W.otherGuardian
    const pic = await photo(W.coach);
    const cut = await photo(W.coach);
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: kid, photoUri: pic, cutoutUri: cut },
      { authData: W.coach },
    );
    signed(await development.playerCardExtras({ athleteId: kid }, { authData: W.coach }), "cutout");

    // The same coach moved to the swim squad: the card is a miss, and files never hands back
    // the photo they uploaded.
    const left = authAs({
      tenantID: W.tenantId,
      userID: W.coach.userID,
      grants: [grant("coach", W.swim.path)],
    });
    expect(await code(development.playerCardExtras({ athleteId: kid }, { authData: left }))).toBe(
      "not_found",
    );
    for (const fileId of [pic, cut]) expect(await download(fileId, left)).toBe("not_found");
    // Nor can they put that photo on the card of a child they do coach now (ACA-3979 F1): it
    // belongs to the first athlete for good, and the miss says nothing about that athlete.
    const coachedNow = W.swim.athletes[1]!; // consented; this coach's team now
    for (const ref of [pic, cut]) {
      const refused = await development
        .setCardPhoto(
          { idempotencyKey: idem(), athleteId: coachedNow, photoUri: ref, cutoutUri: null },
          { authData: left },
        )
        .then(
          () => null,
          (e: { code?: string; details?: unknown }) => [e.code, errorCodeOf(e.details)],
        );
      expect(refused).toEqual(["not_found", "development_that_photo_was_not_found"]);
      // files refuses the move on its own route too (`card_photo` is one-owner there).
      expect(
        await code(
          files.attachFiles(
            { fileIds: [ref], ownerId: coachedNow, readers: [] },
            { authData: left },
          ),
        ),
      ).toBe("not_found");
    }
    const { owners } = await files.fileOwners({ fileIds: [pic, cut] }, { authData: W.coach });
    expect(owners).toHaveLength(2);
    expect(owners.every((o) => o.ownerId === kid)).toBe(true);
    // The card they coach now shows no trace of it.
    noTrace(
      await development.playerCardExtras({ athleteId: coachedNow }, { authData: left }),
      pic,
      cut,
    );

    // The guardians withdraw photo consent (people's athlete-updated).
    const update = (photoConsent: boolean, occurredAt: string) =>
      onAthleteUpdated({
        version: 1,
        dedupeKey: idem(),
        tenantId: W.tenantId,
        athleteId: kid,
        scopePath: W.rootPath,
        firstName: "Kid1",
        lastName: "Family1",
        dateOfBirth: "2017-03-01",
        gender: "male",
        photoConsent,
        selfUserId: null,
        status: "active",
        occurredAt,
      });
    const withdrawnAt = new Date().toISOString();
    await update(false, withdrawnAt);
    // The files and the stored refs are gone: nothing left to sign, through any route.
    expect((await files.fileInfo({ fileIds: [pic, cut] }, { authData: W.coach })).files).toEqual(
      [],
    );
    for (const fileId of [pic, cut]) expect(await download(fileId, W.coach)).toBe("not_found");
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(CardPhotoRow, { athleteId: kid as never }),
    );
    expect(row).toBeNull();
    const off = await development.playerCardExtras(
      { athleteId: kid },
      { authData: W.otherGuardian },
    );
    expect(off.portrait).toEqual({ kind: "silhouette", reason: "no_consent" });
    noTrace(off, pic, cut);
    // A redelivery is harmless.
    await expect(update(false, withdrawnAt)).resolves.toBeUndefined();

    // Consent given again later: the withdrawn photo does not come back.
    await update(true, new Date(Date.now() + 1000).toISOString());
    const back = await development.playerCardExtras({ athleteId: kid }, { authData: W.coach });
    expect(back.photoConsent).toBe(true);
    expect(back.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
  });

  /** Which of these files files still has (the rest are deleted: objects and rows). */
  const left = async (...fileIds: string[]): Promise<string[]> =>
    (await files.fileInfo({ fileIds }, { authData: W.coach })).files.map((f) => f.id).sort();

  it("a replaced or removed photo is deleted, not kept (ACA-3979)", async () => {
    const kid = W.u10.athletes[3]!; // consented; in W.coach's team
    const set = (photoUri: string | null, cutoutUri: string | null) =>
      development.setCardPhoto(
        { idempotencyKey: idem(), athleteId: kid, photoUri, cutoutUri },
        { authData: W.coach },
      );
    const p1 = await photo(W.coach);
    const c1 = await photo(W.coach);
    await set(p1, c1);
    expect(await left(p1, c1)).toEqual([p1, c1].sort());

    // Replace: the old photo and cut-out go.
    const p2 = await photo(W.coach);
    const c2 = await photo(W.coach);
    await set(p2, c2);
    expect(await left(p1, c1, p2, c2)).toEqual([p2, c2].sort());
    for (const fileId of [p1, c1]) expect(await download(fileId, W.coach)).toBe("not_found");
    signed(await development.playerCardExtras({ athleteId: kid }, { authData: W.coach }), "cutout");

    // Same photo, new cut-out: only the old cut-out goes. Then the cut-out dropped: it goes.
    const c3 = await photo(W.coach);
    await set(p2, c3);
    expect(await left(p2, c2, c3)).toEqual([p2, c3].sort());
    await set(p2, null);
    expect(await left(p2, c3)).toEqual([p2]);
    signed(await development.playerCardExtras({ athleteId: kid }, { authData: W.coach }), "photo");

    // Repeated replaces leave exactly the current files attached to the athlete.
    let last = p2;
    const all = [p1, c1, p2, c2, c3];
    for (let i = 0; i < 3; i++) {
      const next = await photo(W.coach);
      all.push(next);
      await set(next, null);
      last = next;
    }
    expect(await left(...all)).toEqual([last]);
    const { owners } = await files.fileOwners({ fileIds: [last] }, { authData: W.coach });
    expect(owners).toEqual([{ fileId: last, ownerId: kid }]);

    // Removed: the file goes and the card shows no photo.
    await set(null, null);
    expect(await left(...all)).toEqual([]);
    const off = await development.playerCardExtras({ athleteId: kid }, { authData: W.coach });
    expect(off.portrait).toEqual({ kind: "silhouette", reason: "no_photo" });
    noTrace(off, ...all);
  });

  it("an owed purge after a re-grant leaves no older card photo file behind (ACA-3979)", async () => {
    const kid = W.u10.athletes[3]!; // consented; in W.coach's team
    const attach = (fileIds: string[]) =>
      files.attachFiles({ fileIds, ownerId: kid, readers: [] }, { authData: W.coach });
    const set = (photoUri: string | null, cutoutUri: string | null) =>
      development.setCardPhoto(
        { idempotencyKey: idem(), athleteId: kid, photoUri, cutoutUri },
        { authData: W.coach },
      );
    const tick = () => new Promise((r) => setTimeout(r, 20));
    const at = async (): Promise<Date> => {
      await tick();
      const d = new Date();
      await tick();
      return d;
    };

    // The card at the withdrawal still holds its photo, and an older source photo (whose delete
    // failed) is still attached to the athlete. The owed purge takes both, and the row.
    const before = await photo(W.coach);
    const leftover = await photo(W.coach);
    await set(before, null);
    await attach([leftover]);
    const firstAt = await at();
    expect(await withdrawCardPhoto(W.tenantId, kid, { madeBefore: firstAt })).toBe(true);
    expect(await left(before, leftover)).toEqual([]);

    // Again, but consent was given again and a photo set after the withdrawal before the owed
    // purge ran: the new photo stays (its cut-out was uploaded before the withdrawal but set after
    // it, so it stays too), a file uploaded after the withdrawal stays, every older file goes.
    const before2 = await photo(W.coach);
    const leftover2 = await photo(W.coach);
    const pickedEarly = await photo(W.coach);
    await set(before2, null);
    await attach([leftover2]);
    const secondAt = await at();
    const after = await photo(W.coach);
    await set(after, pickedEarly);
    expect(await left(before2)).toEqual([]); // replaced: deleted at once
    const inFlight = await photo(W.coach);
    await attach([inFlight]);
    expect(await withdrawCardPhoto(W.tenantId, kid, { madeBefore: secondAt })).toBe(false);
    expect(await left(leftover2, after, pickedEarly, inFlight)).toEqual(
      [after, pickedEarly, inFlight].sort(),
    );
    signed(await development.playerCardExtras({ athleteId: kid }, { authData: W.coach }), "cutout");
  });
});
