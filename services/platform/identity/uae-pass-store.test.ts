import { fromPublicId, uuidv7 } from "@academorix/db";
import { keyringFrom } from "@academorix/backend-kit/token-crypto";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { authAs, testSlug } from "../../lib/testing";
import { db } from "./db";
import { holdPendingIdentity, readUaePassProfile, type UaePassIdentity } from "./uae-pass";
import { uaePassAccountHooks } from "./uae-pass-hooks";
import {
  deleteUaePassIdentity,
  saveUaePassIdentity,
  uaePassIdentityOf,
  userWithIdnHash,
} from "./uae-pass-store";

/*
 * Backlog 16.3 / ADR 0030: the verified attributes UAE PASS returns are saved per user after the
 * link is written, refreshed on later sign-ins, read back only by their own user and only masked,
 * deleted on unlink — and no UAE PASS token stays on the account row.
 */

const crypto = {
  keyring: () => keyringFrom({ value: undefined, allowDevKey: true, name: "test" }),
  hashKey: () => "sentinel-uaepass-idn-hash-a81c-never-printed",
};

async function user(tag: string) {
  const u = await identity.createUser({
    email: `${testSlug(tag)}@example.test`,
    name: `${tag} user`,
    password: null,
    givenName: tag,
    familyName: "User",
  });
  return {
    id: fromPublicId("user", u.userId),
    authData: authAs({ userID: u.userId, tenantID: null, grants: [] }),
  };
}

function uaeIdentity(subject: string, userType: string, idn: string | null): UaePassIdentity {
  return readUaePassProfile(
    {
      uuid: subject,
      userType,
      fullnameEN: "Omar Saeed",
      fullnameAR: "عمر سعيد",
      nationalityEN: "ARE",
      email: "omar@example.test",
      mobile: "971500000001",
      ...(idn ? { idn } : {}),
    },
    crypto,
  )!;
}

async function linkAccount(userId: string, subject: string) {
  await db.exec`
    INSERT INTO "account" (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
    VALUES (${uuidv7()}, ${subject}, 'uaepass', ${userId}, now(), now())`;
}

describe("uae pass verified identity", () => {
  it("saves, reads back masked, refreshes and deletes", async () => {
    const u = await user("uae-a");
    const subject = `uae-sub-${testSlug("a")}`;
    await linkAccount(u.id, subject);
    const i = uaeIdentity(subject, "SOP3", "784-1985-7654321-2");
    await saveUaePassIdentity(u.id, i);

    const view = await uaePassIdentityOf(u.id);
    expect(view).toMatchObject({
      userType: "SOP3",
      idVerified: true,
      fullNameEn: "Omar Saeed",
      fullNameAr: "عمر سعيد",
      emiratesIdMasked: "•••• 3212",
    });
    expect(JSON.stringify(view)).not.toContain("784198576543212");
    expect(await userWithIdnHash(i.idn!.hash)).toBe(u.id);

    // The stored number is sealed, never in the clear.
    const raw = await db.queryRow<{ idn_sealed: string; idn_hash: string }>`
      SELECT idn_sealed, idn_hash FROM uae_pass_identities WHERE user_id = ${u.id}`;
    expect(raw?.idn_sealed).not.toContain("784198576543212");
    expect(raw?.idn_hash).not.toContain("784198576543212");

    // A later SOP1 sign-in (downgrade) drops the Emirates ID and the verified flag.
    await saveUaePassIdentity(u.id, uaeIdentity(subject, "SOP1", null));
    expect(await uaePassIdentityOf(u.id)).toMatchObject({
      userType: "SOP1",
      idVerified: false,
      emiratesIdMasked: null,
    });
    expect(await userWithIdnHash(i.idn!.hash)).toBeNull();

    await deleteUaePassIdentity(u.id);
    expect(await uaePassIdentityOf(u.id)).toBeNull();
  });

  it("one Emirates ID can't verify two accounts", async () => {
    const a = await user("uae-dup-a");
    const b = await user("uae-dup-b");
    await saveUaePassIdentity(
      a.id,
      uaeIdentity(`uae-d1-${testSlug("x")}`, "SOP2", "784-1970-1111111-1"),
    );
    await expect(
      saveUaePassIdentity(
        b.id,
        uaeIdentity(`uae-d2-${testSlug("y")}`, "SOP2", "784-1970-1111111-1"),
      ),
    ).rejects.toBeTruthy();
  });

  it("GET /identity/me/uae-pass answers the caller's own identity only", async () => {
    const owner = await user("uae-owner");
    const other = await user("uae-other");
    const subject = `uae-sub-${testSlug("me")}`;
    await linkAccount(owner.id, subject);
    await saveUaePassIdentity(owner.id, uaeIdentity(subject, "SOP2", "784-2001-2222222-3"));

    const mine = await identity.myUaePass({ authData: owner.authData });
    expect(mine.identity?.emiratesIdMasked).toBe("•••• 2223");
    expect(JSON.stringify(mine)).not.toContain("784200122222223");
    expect((await identity.myUaePass({ authData: other.authData })).identity).toBeNull();
  });

  it("an identity without its account link reads as not linked", async () => {
    const u = await user("uae-unlinked");
    await saveUaePassIdentity(u.id, uaeIdentity(`uae-sub-${testSlug("nl")}`, "SOP2", null));
    expect(await uaePassIdentityOf(u.id)).toBeNull();
  });

  it("the account hooks keep no UAE PASS token, save after the write and delete on unlink", async () => {
    const before = await uaePassAccountHooks.create.before({
      providerId: "uaepass",
      accessToken: "fake-access-token",
      refreshToken: "fake-refresh-token",
      idToken: "fake-id-token",
    });
    expect(before?.data).toMatchObject({ accessToken: null, refreshToken: null, idToken: null });
    expect(
      await uaePassAccountHooks.create.before({ providerId: "google", accessToken: "t" }),
    ).toBeUndefined();
    expect(
      (await uaePassAccountHooks.update.before({ providerId: "uaepass", accessToken: "t" }))?.data,
    ).toMatchObject({ accessToken: null });

    const u = await user("uae-hook");
    const subject = `uae-sub-${testSlug("hook")}`;
    await linkAccount(u.id, subject);
    holdPendingIdentity(uaeIdentity(subject, "SOP3", "784-1999-3333333-4"));
    await uaePassAccountHooks.create.after({
      providerId: "uaepass",
      userId: u.id,
      accountId: subject,
    });
    expect((await uaePassIdentityOf(u.id))?.emiratesIdMasked).toBe("•••• 3334");

    await uaePassAccountHooks.delete.after({
      providerId: "uaepass",
      userId: u.id,
      accountId: subject,
    });
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM uae_pass_identities WHERE user_id = ${u.id}`;
    expect(left?.n).toBe(0);
  });

  it("the status endpoint is public", async () => {
    const s = await identity.uaePassStatus();
    expect(s.providerId).toBe("uaepass");
    expect(typeof s.enabled).toBe("boolean");
  });
});
