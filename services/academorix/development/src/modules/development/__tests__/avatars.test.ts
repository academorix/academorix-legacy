import { errorCodeOf, fakeAvatarProvider, type AvatarProvider } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { development, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../../../platform/files/src/infra/buckets";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan.action";
import { _setAvatarProvider } from "../actions/api-avatars.action";
import { CardAvatarRow, DevAthleteRow } from "../../../database/entities/entities";
import { setFamilyConsentForTests } from "../services/family-consent.service";
import { getOrm } from "../../../database/orm";
import { onAthleteUpdated } from "../listeners/subscriptions.listener";
import { code, devWorld, type DevWorld } from "../../../__tests__/test-world";

let W: DevWorld;
/** Which children's families have given the first-use family consent (27 Nov 2026). */
const familyConsent = new Set<string>();
beforeAll(async () => {
  W = await devWorld("avatar");
  // Safety does not know this world's athletes: the world says which families gave the consent.
  // Every family here has, as a family that uses the app; the gate test takes one back.
  for (const team of [W.u10, W.u12, W.swim]) for (const id of team.athletes) familyConsent.add(id);
  setFamilyConsentForTests((_tenantId, ids) => ids.filter((id) => familyConsent.has(id)));
});
afterAll(() => setFamilyConsentForTests(null));
afterEach(() => _setAvatarProvider(null));

/** A clean `card_photo` (or other) upload by `who` (local scan run inline). */
async function photo(who: AuthData, purpose = "card_photo"): Promise<string> {
  const bytes = Buffer.from("png-bytes");
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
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
    purpose,
    ownerId: null,
    mime: "image/png",
    sizeBytes: bytes.length,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

/** The file is gone (objects and row): files knows nothing of it any more. */
const gone = async (fileId: string) =>
  (await files.fileInfo({ fileIds: [fileId] }, { authData: W.coach })).files.length === 0;

const avatarRow = async (athleteId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOne(CardAvatarRow, { athleteId: athleteId as never }),
  );

const create = (athleteId: string, photoFileId: string, who: AuthData) =>
  development.createCardAvatar(
    { idempotencyKey: idem(), athleteId, photoFileId },
    { authData: who },
  );

describe("stylised avatars (row 12.25)", () => {
  it("needs photo consent, the athlete's coach or guardian, and a file id", async () => {
    const pic = await photo(W.coach);
    // u10.athletes[0] has no photo consent.
    expect(await code(create(W.u10.athletes[0]!, pic, W.coach))).toBe("failed_precondition");
    // A coach of another team can't see this athlete at all.
    expect(await code(create(W.u10.athletes[1]!, pic, W.otherCoach))).toBe("not_found");
    expect(await code(create(W.u10.athletes[1]!, "not-a-file", W.coach))).toBe("invalid_argument");
    // Someone else's upload is not readable as the photo.
    expect(await code(create(W.u10.athletes[1]!, pic, W.headCoach))).toBe("failed_precondition");
  });

  it("refuses a photoreal result and removes the provider copy", async () => {
    const fake = fakeAvatarProvider();
    const photoreal: AvatarProvider = {
      key: fake.key,
      remove: fake.remove,
      async create(req) {
        return { ...(await fake.create(req)), style: "photoreal" };
      },
    };
    _setAvatarProvider(photoreal);
    const kid = W.u10.athletes[1]!;
    const src = await photo(W.coach);
    expect(await code(create(kid, src, W.coach))).toBe("failed_precondition");
    expect(fake.removed).toEqual([`fake-avatar-${kid}`]);
    expect(await avatarRow(kid)).toBeNull();
    // The provider had the photo: it is deleted even though the result was refused (ACA-3979).
    expect(await gone(src)).toBe(true);
  });

  it("stores the model and render as files; a consent withdrawal deletes all of it", async () => {
    const fake = fakeAvatarProvider();
    _setAvatarProvider(fake);
    const kid = W.u10.athletes[2]!;
    const src = await photo(W.coach);
    const out = await create(kid, src, W.coach);
    expect(out.athleteId).toBe(kid);
    // The source photo is deleted right after the provider call (ACA-3979, minimisation).
    expect(await gone(src)).toBe(true);
    const info = await files.fileInfo(
      { fileIds: [out.modelFileId, out.renderFileId] },
      { authData: W.coach },
    );
    expect(info.files.map((f) => [f.purpose, f.mime]).sort()).toEqual([
      ["avatar_model", "model/gltf-binary"],
      ["avatar_render", "image/png"],
    ]);
    expect(await avatarRow(kid)).not.toBeNull();
    // The card extras hand the render id to the athlete's coach (the client signs it once clean).
    const extras = await development.playerCardExtras({ athleteId: kid }, { authData: W.coach });
    expect(extras.avatarFileId).toBe(out.renderFileId);
    expect(extras.can.makeAvatar).toBe(true);
    // Studio's board tokens / replay figures read the render the same way: consented only.
    const renders = () =>
      development.cardAvatarRendersInternal({
        tenantId: W.tenantId,
        athleteIds: [kid, W.u10.athletes[0]!, "not-an-athlete"],
      });
    expect((await renders()).renders).toEqual([{ athleteId: kid, renderFileId: out.renderFileId }]);

    // A source photo whose delete after the provider call failed stays attached to the athlete
    // (sealed), as createCardAvatar leaves it: the withdrawal sweep must remove it too.
    const leftover = await photo(W.coach);
    await files.attachFiles(
      { fileIds: [leftover], ownerId: kid, readers: [] },
      { authData: W.coach },
    );
    expect(await gone(leftover)).toBe(false);

    const withdrawn = {
      version: 1 as const,
      dedupeKey: idem(),
      tenantId: W.tenantId,
      athleteId: kid,
      scopePath: W.rootPath,
      firstName: "Kid2",
      lastName: "Family2",
      dateOfBirth: "2017-03-01",
      gender: "male",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    await onAthleteUpdated(withdrawn);
    expect(await avatarRow(kid)).toBeNull();
    expect(fake.removed).toEqual([`fake-avatar-${kid}`]);
    expect(await gone(leftover)).toBe(true);
    const after = await development.playerCardExtras({ athleteId: kid }, { authData: W.coach });
    expect(after.avatarFileId).toBeNull();
    expect(after.can.makeAvatar).toBe(false);
    expect((await renders()).renders).toEqual([]);
    expect(
      (
        await files.fileInfo(
          { fileIds: [out.modelFileId, out.renderFileId] },
          { authData: W.coach },
        )
      ).files,
    ).toEqual([]);
    // Redelivery is harmless.
    await onAthleteUpdated(withdrawn);
    expect(fake.removed).toHaveLength(1);
    // And without consent no new avatar can be made.
    expect(await code(create(kid, await photo(W.coach), W.coach))).toBe("failed_precondition");
  });
});

describe("a child's photo needs the first-use family consent (27 Nov 2026)", () => {
  it("is refused with a typed answer and never reaches the provider without it", async () => {
    const fake = fakeAvatarProvider();
    const sent: string[] = [];
    _setAvatarProvider({
      ...fake,
      async create(req) {
        sent.push(req.athleteId);
        return fake.create(req);
      },
    });
    // Photo consent given, the coach reaches the child: only the family consent is missing. (No
    // avatar is made here, so the later tests on this child start from none.)
    const kid = W.u10.athletes.at(1);
    if (!kid) throw new Error("the world has a second U10 athlete");
    familyConsent.delete(kid);
    try {
      const refused = await create(kid, await photo(W.coach), W.coach).then(
        () => null,
        (e: { code?: string; details?: unknown }) => [e.code, errorCodeOf(e.details)],
      );
      expect(refused).toEqual(["failed_precondition", "development_family_consent_required"]);
      expect(sent).toEqual([]);
      expect(await avatarRow(kid)).toBeNull();
      // Someone who can't reach the athlete still gets not_found, never the consent answer.
      expect(await code(create(kid, await photo(W.otherCoach), W.otherCoach))).toBe("not_found");
    } finally {
      familyConsent.add(kid);
    }
  });
});

describe("an uploaded card photo (row 15.30)", () => {
  it("is attached to the athlete and served as a signed URL; another kind of upload is refused", async () => {
    const kid = W.u10.athletes[1]!;
    const doc = await photo(W.coach, "document");
    expect(
      await code(
        development.setCardPhoto(
          { idempotencyKey: idem(), athleteId: kid, photoUri: doc, cutoutUri: null },
          { authData: W.coach },
        ),
      ),
    ).toBe("invalid_argument");
    const pic = await photo(W.coach);
    const cut = await photo(W.coach);
    const x = await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: kid, photoUri: pic, cutoutUri: cut },
      { authData: W.coach },
    );
    expect(x.portrait.kind).toBe("cutout");
    const uri = (x.portrait as { uri: string }).uri;
    expect(uri).toMatch(/^https?:/);
    expect(uri).not.toContain(cut);
    // Attached to the athlete: the owner service vouches for it.
    const signed = await files.ownedFileUrl(
      { fileId: pic, ownerId: kid, purpose: "card_photo" },
      { authData: W.coach },
    );
    expect(signed.url).toBeTruthy();
  });
});

describe("the avatar's source photo (ACA-3979)", () => {
  it("is deleted when the provider fails, and the provider's error stays the answer", async () => {
    _setAvatarProvider({
      ...fakeAvatarProvider(),
      async create() {
        throw new Error("avatar provider unavailable");
      },
    } as AvatarProvider);
    const kid = W.u10.athletes[1]!; // no avatar is made here (B1 below starts from none)
    const src = await photo(W.coach);
    await expect(create(kid, src, W.coach)).rejects.toBeTruthy();
    expect(await avatarRow(kid)).toBeNull();
    expect(await gone(src)).toBe(true);
  });

  it("is refused when it is another athlete's card photo or not a card photo; never sent", async () => {
    const fake = fakeAvatarProvider();
    const sent: string[] = [];
    _setAvatarProvider({
      ...fake,
      async create(req) {
        sent.push(req.athleteId);
        return fake.create(req);
      },
    });
    // The coach's own upload, on one child's card: not the photo of another child's avatar.
    const onCard = await photo(W.coach);
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: W.u10.athletes[1]!, photoUri: onCard, cutoutUri: null },
      { authData: W.coach },
    );
    const refused = await create(W.u10.athletes[3]!, onCard, W.coach).then(
      () => null,
      (e: { code?: string; details?: unknown }) => [e.code, errorCodeOf(e.details)],
    );
    expect(refused).toEqual(["not_found", "development_that_photo_was_not_found"]);
    expect(await gone(onCard)).toBe(false); // still the first child's card photo
    // Another kind of upload is not a card photo.
    const doc = await photo(W.coach, "document");
    expect(await code(create(W.u10.athletes[1]!, doc, W.coach))).toBe("invalid_argument");
    expect(sent).toEqual([]);
    expect(await avatarRow(W.u10.athletes[3]!)).toBeNull();
  });

  it("keeps the athlete's current card photo; a separate source photo goes", async () => {
    _setAvatarProvider(fakeAvatarProvider());
    const kid = W.u12.athletes[2]!; // consented; W.otherCoach coaches the U12s
    const pic = await photo(W.otherCoach);
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: kid, photoUri: pic, cutoutUri: null },
      { authData: W.otherCoach },
    );
    await create(kid, pic, W.otherCoach);
    expect(await avatarRow(kid)).not.toBeNull();
    expect(await gone(pic)).toBe(false);
    const owned = await files.fileOwners({ fileIds: [pic] }, { authData: W.otherCoach });
    expect(owned.owners).toEqual([{ fileId: pic, ownerId: kid }]);
    // A remake from a fresh upload: that one goes, the card photo stays.
    const src = await photo(W.otherCoach);
    await create(kid, src, W.otherCoach);
    expect(await gone(src)).toBe(true);
    expect(await gone(pic)).toBe(false);
  });
});

describe("a consent withdrawal whose purge failed (B1)", () => {
  it("is finished by the redelivery of the same versioned message", async () => {
    const fake = fakeAvatarProvider();
    let failed = false;
    _setAvatarProvider({
      ...fake,
      remove: async (ref: string) => {
        if (!failed) {
          failed = true;
          throw new Error("avatar provider unavailable");
        }
        return fake.remove(ref);
      },
    } as AvatarProvider);
    const kid = W.u10.athletes[1]!;
    await create(kid, await photo(W.coach), W.coach);
    expect(await avatarRow(kid)).not.toBeNull();
    const withdrawn = {
      version: 1 as const,
      dedupeKey: idem(),
      tenantId: W.tenantId,
      athleteId: kid,
      scopePath: W.rootPath,
      firstName: "Kid",
      lastName: "Family",
      dateOfBirth: "2017-03-01",
      gender: "male",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      sourceSeq: 50,
      occurredAt: new Date().toISOString(),
    };
    // The row commits (consent false, seq 50), then the purge throws: the handler fails.
    await expect(onAthleteUpdated(withdrawn)).rejects.toThrow("unavailable");
    expect(await avatarRow(kid)).not.toBeNull();
    // Redelivery: the version check ignores it (equal seq), yet the purge runs again.
    await onAthleteUpdated(withdrawn);
    expect(await avatarRow(kid)).toBeNull();
    expect(fake.removed).toEqual([`fake-avatar-${kid}`]);
  });
});

describe("withdrawals that must still purge (L1, H2)", () => {
  const msg = (kid: string, over: Record<string, unknown>) => ({
    version: 1 as const,
    dedupeKey: idem(),
    tenantId: W.tenantId,
    athleteId: kid,
    scopePath: W.rootPath,
    firstName: "Kid3",
    lastName: "Family3",
    dateOfBirth: "2017-03-01",
    gender: "male",
    photoConsent: true,
    selfUserId: null,
    status: "active",
    occurredAt: new Date().toISOString(),
    ...over,
  });
  const devRow = async (athleteId: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
    );
  const kid = () => W.u10.athletes[3]!;

  it("L1: a re-grant applied before the redelivery doesn't keep the pre-withdrawal avatar", async () => {
    const fake = fakeAvatarProvider();
    let failed = false;
    _setAvatarProvider({
      ...fake,
      remove: async (ref: string) => {
        if (!failed) {
          failed = true;
          throw new Error("avatar provider unavailable");
        }
        return fake.remove(ref);
      },
    } as AvatarProvider);
    await create(kid(), await photo(W.coach), W.coach);
    await onAthleteUpdated(msg(kid(), { sourceSeq: 70 }));
    // Withdrawal at 71: the row commits, the purge throws.
    await expect(
      onAthleteUpdated(msg(kid(), { photoConsent: false, sourceSeq: 71 })),
    ).rejects.toThrow("unavailable");
    expect(await devRow(kid())).toMatchObject({
      photoConsent: false,
      purgeOwedAt: expect.any(Date),
    });
    // A re-grant at 72 lands before the redelivery of 71 (which is older now).
    await onAthleteUpdated(msg(kid(), { photoConsent: true, sourceSeq: 72 }));
    expect(await avatarRow(kid())).toBeNull();
    expect(await devRow(kid())).toMatchObject({ photoConsent: true, purgeOwedAt: null });
    await onAthleteUpdated(msg(kid(), { photoConsent: false, sourceSeq: 71 })); // ignored, older
    expect(await devRow(kid())).toMatchObject({ photoConsent: true, sourceSeq: 72 });
  });

  it("H2: an unversioned withdrawal (an older people instance) still purges; it never grants", async () => {
    const fake = fakeAvatarProvider();
    _setAvatarProvider(fake);
    await create(kid(), await photo(W.coach), W.coach);
    await onAthleteUpdated(msg(kid(), { sourceSeq: 80 }));
    await onAthleteUpdated(msg(kid(), { photoConsent: false })); // no sourceSeq
    expect(await devRow(kid())).toMatchObject({ photoConsent: false, sourceSeq: 80 });
    expect(await avatarRow(kid())).toBeNull();
    expect(fake.removed).toEqual([`fake-avatar-${kid()}`]);
    await onAthleteUpdated(msg(kid(), { photoConsent: true })); // unversioned grant: ignored
    expect(await devRow(kid())).toMatchObject({ photoConsent: false });
  });

  it("L2: an avatar made after the re-grant is not purged by a late redelivery of the owed purge", async () => {
    const fake = fakeAvatarProvider();
    let removes = 0;
    _setAvatarProvider({
      ...fake,
      remove: async (ref: string) => {
        // The first two purges fail (the withdrawal's, then the re-grant's retry).
        if (++removes <= 2) throw new Error("avatar provider unavailable");
        return fake.remove(ref);
      },
    } as AvatarProvider);
    const k = kid();
    await onAthleteUpdated(msg(k, { sourceSeq: 100 }));
    await create(k, await photo(W.coach), W.coach);
    await expect(onAthleteUpdated(msg(k, { photoConsent: false, sourceSeq: 101 }))).rejects.toThrow(
      "unavailable",
    );
    const grant = msg(k, { photoConsent: true, sourceSeq: 102 });
    await expect(onAthleteUpdated(grant)).rejects.toThrow("unavailable");
    expect(await devRow(k)).toMatchObject({ photoConsent: true, purgeOwedAt: expect.any(Date) });
    // Consent is on again: a new avatar is made (the remake removes the stale one first).
    await create(k, await photo(W.coach), W.coach);
    const made = await avatarRow(k);
    expect(made).not.toBeNull();
    // The grant is redelivered: the owed purge only covers what existed at the withdrawal.
    await onAthleteUpdated(grant);
    expect(await avatarRow(k)).not.toBeNull();
    expect((await avatarRow(k))!.createdAt).toEqual(made!.createdAt);
    expect(await devRow(k)).toMatchObject({ photoConsent: true, purgeOwedAt: null });
  });
});
