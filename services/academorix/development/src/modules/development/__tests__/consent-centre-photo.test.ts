import { fakeAvatarProvider } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { development, files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { idem } from "../../../../../../platform/service-kit/testing";
import { careFiles } from "../../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan.action";
import { _setAvatarProvider } from "../actions/api-avatars.action";
import { CardAvatarRow, DevAthleteRow } from "../../../database/entities/entities";
import { setFamilyConsentForTests } from "../services/family-consent.service";
import { getOrm } from "../../../database/orm";
import { onConsentCentreChanged } from "../listeners/subscriptions.listener";
import { code, devWorld, type DevWorld } from "../../../__tests__/test-world";

/*
 * ACA-1207: the card photo panel and the generic Photos row write the Consent Centre (safety), and
 * `mobile.cardPhoto.withdrawBody` says a "no" takes the photo off the player card, stops the card
 * being shared as a picture and deletes the stylised avatar. These tests hold the server to those
 * words: a Consent Centre Photos "no" reaches development, not only community.
 */
let W: DevWorld;
beforeAll(async () => {
  W = await devWorld("ccphoto");
  // A stylised avatar also needs the child's first-use family consent (owner decision of 27 Nov
  // 2026; development family-consent.ts). Safety does not know this world's athletes, so the world
  // says which families gave it: every family here has, as a family that uses the app (as
  // avatars.test.ts does). What these tests hold is the Consent Centre Photos answer.
  const families = new Set([W.u10, W.u12, W.swim].flatMap((t) => t.athletes));
  setFamilyConsentForTests((_tenantId, ids) => ids.filter((id) => families.has(id)));
});
afterAll(() => setFamilyConsentForTests(null));
afterEach(() => _setAvatarProvider(null));

const base = Date.now();
const at = (s: number) => new Date(base + s * 1000).toISOString();

const centre = (athleteId: string, granted: boolean, s: number, kind = "photo") =>
  onConsentCentreChanged({
    version: 1,
    dedupeKey: idem(),
    tenantId: W.tenantId,
    athleteId,
    kind,
    granted,
    occurredAt: at(s),
  });

const card = (athleteId: string) =>
  development.playerCardExtras({ athleteId }, { authData: W.coach });

const stored = async (athleteId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOne(DevAthleteRow, { id: athleteId }),
  );

/** The world's u10 athlete `Kid<i>`. */
function kidAt(i: number): string {
  const kid = W.u10.athletes[i];
  if (!kid) throw new Error(`the test world has no u10 athlete ${i}`);
  return kid;
}

/** people's guardian answer for a u10 athlete (`Kid<i>`), as athlete-updated would carry it. */
const people = (i: number, photoConsent: boolean) =>
  development.syncAthlete({
    tenantId: W.tenantId,
    athlete: {
      id: kidAt(i),
      firstName: `Kid${i}`,
      lastName: `Family${i}`,
      dateOfBirth: "2017-03-01",
      gender: "male",
      photoConsent,
    },
  });

/** A clean `card_photo` upload by `who` (local scan run inline). */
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

describe("a Consent Centre Photos answer reaches the player card (ACA-1207)", () => {
  it("a no takes a stored photo off the card; a later yes gives back what the guardians allow", async () => {
    const kid = kidAt(1);
    await development.setCardPhoto(
      { idempotencyKey: idem(), athleteId: kid, photoUri: "files/fil_cc1", cutoutUri: null },
      { authData: W.coach },
    );
    expect((await card(kid)).photoConsent).toBe(true);

    await centre(kid, false, 10);
    const off = await card(kid);
    expect(off.photoConsent).toBe(false);
    expect(off.portrait).toEqual({ kind: "silhouette", reason: "no_consent" });
    expect(off.can.setPhoto).toBe(false);
    expect(off.can.makeAvatar).toBe(false);

    // people's own yes arriving afterwards does not undo the Consent Centre's no.
    await people(1, true);
    expect((await card(kid)).photoConsent).toBe(false);

    // An older yes delivered late (Pub/Sub has no order) changes nothing.
    await centre(kid, true, 5);
    expect((await card(kid)).photoConsent).toBe(false);
    // A redelivered no is harmless.
    await centre(kid, false, 10);
    expect((await card(kid)).photoConsent).toBe(false);

    await centre(kid, true, 20);
    expect((await card(kid)).photoConsent).toBe(true);
  });

  it("a Consent Centre yes never grants what the guardians' own answer withholds", async () => {
    const kid = kidAt(0); // no guardian photo consent in the world
    await centre(kid, true, 30);
    expect((await card(kid)).photoConsent).toBe(false);
    const row = await stored(kid);
    expect(row?.ccPhoto).toBe(true);
    expect(row?.guardianPhotoConsent).toBe(false);
  });

  it("other Consent Centre kinds are left to their own services", async () => {
    const kid = kidAt(3);
    await centre(kid, false, 40, "video");
    expect((await card(kid)).photoConsent).toBe(true);
    expect((await stored(kid))?.ccPhoto).toBeNull();
  });

  it("a no for an athlete not known here yet is retried, a yes is dropped", async () => {
    const unknown = newPublicId("athlete");
    await expect(centre(unknown, false, 50)).rejects.toThrow("retried");
    await expect(centre(unknown, true, 51)).resolves.toBeUndefined();
  });
});

describe("a Consent Centre Photos no deletes the stylised avatar (ACA-1207)", () => {
  it("removes the files, the provider copy and the row, and no new avatar can be made", async () => {
    const fake = fakeAvatarProvider();
    _setAvatarProvider(fake);
    const kid = kidAt(2);
    const out = await development.createCardAvatar(
      { idempotencyKey: idem(), athleteId: kid, photoFileId: await photo(W.coach) },
      { authData: W.coach },
    );
    expect((await card(kid)).avatarFileId).toBe(out.renderFileId);

    await centre(kid, false, 60);
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(CardAvatarRow, { athleteId: kid }),
    );
    expect(row).toBeNull();
    expect(fake.removed).toEqual([`fake-avatar-${kid}`]);
    expect((await card(kid)).avatarFileId).toBeNull();
    expect(
      (
        await files.fileInfo(
          { fileIds: [out.modelFileId, out.renderFileId] },
          { authData: W.coach },
        )
      ).files,
    ).toEqual([]);
    // The purge finished, so nothing is owed any more; a redelivery removes nothing twice.
    expect((await stored(kid))?.purgeOwedAt).toBeNull();
    await centre(kid, false, 60);
    expect(fake.removed).toHaveLength(1);
    const pic = await photo(W.coach);
    expect(
      await code(
        development.createCardAvatar(
          { idempotencyKey: idem(), athleteId: kid, photoFileId: pic },
          { authData: W.coach },
        ),
      ),
    ).toBe("failed_precondition");
  });
});
