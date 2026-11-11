import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { db } from "./db";
import { AVATAR_FACE_IDS } from "@academorix/domain";

import { cleanAvatarChoice, cleanPreferredName } from "./profile";

/*
 * Spec 057 V.35: the member sets their own preferred name; it shows on `me`, only the caller's
 * row is written, writes are idempotent, and a verified phone (only) is returned on `me`.
 */

async function user(tag: string) {
  const u = await identity.createUser({
    email: `${testSlug(tag)}@example.test`,
    name: `${tag} Legal`,
    password: null,
    givenName: tag,
    familyName: "Legal",
  });
  return {
    id: u.userId,
    as: { authData: authAs({ userID: u.userId, tenantID: null, grants: [] }) },
  };
}

const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code: string }) => e.code,
  );

describe("cleanPreferredName", () => {
  it("trims, single-spaces and clears blanks", () => {
    expect(cleanPreferredName("  Mo   Salah ")).toBe("Mo Salah");
    expect(cleanPreferredName("   ")).toBeNull();
    expect(cleanPreferredName(null)).toBeNull();
    expect(cleanPreferredName("حصة")).toBe("حصة");
  });

  it("refuses hidden characters and over-long names", () => {
    expect(() => cleanPreferredName("Mo\u202eevil")).toThrow();
    expect(() => cleanPreferredName("Mo\u0000")).toThrow();
    expect(() => cleanPreferredName("x".repeat(61))).toThrow();
    expect(cleanPreferredName("x".repeat(60))).toHaveLength(60);
  });
});

describe("PATCH /identity/me/profile", () => {
  it("sets, shows on me, and clears the preferred name", async () => {
    const u = await user("pfa");
    expect((await identity.me(u.as)).user.preferredName).toBeNull();
    const r = await identity.saveMyProfile({ idempotencyKey: idem(), preferredName: " Mo " }, u.as);
    expect(r.preferredName).toBe("Mo");
    const me = await identity.me(u.as);
    expect(me.user).toMatchObject({ preferredName: "Mo", firstName: "pfa", lastName: "Legal" });
    await identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "" }, u.as);
    expect((await identity.me(u.as)).user.preferredName).toBeNull();
  });

  it("writes only the caller's row", async () => {
    const a = await user("pfb");
    const b = await user("pfc");
    await identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "Alpha" }, a.as);
    expect((await identity.me(b.as)).user.preferredName).toBeNull();
  });

  it("a replayed key returns the first answer and writes once", async () => {
    const u = await user("pfd");
    const key = idem();
    await identity.saveMyProfile({ idempotencyKey: key, preferredName: "First" }, u.as);
    const replay = await identity.saveMyProfile(
      { idempotencyKey: key, preferredName: "Second" },
      u.as,
    );
    expect(replay.preferredName).toBe("First");
    expect((await identity.me(u.as)).user.preferredName).toBe("First");
  });

  it("refuses a bad name and leaves the stored one", async () => {
    const u = await user("pfe");
    await identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "Kept" }, u.as);
    expect(
      await code(
        identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "y".repeat(61) }, u.as),
      ),
    ).toBe("invalid_argument");
    expect((await identity.me(u.as)).user.preferredName).toBe("Kept");
  });

  it("returns the phone on me only once it is verified", async () => {
    const u = await user("pff");
    const id = fromPublicId("user", u.id);
    const phone = `+9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    await db.exec`UPDATE "user" SET "phoneNumber" = ${phone}, "phoneNumberVerified" = false WHERE id = ${id}`;
    expect((await identity.me(u.as)).user.phone).toBeNull();
    await db.exec`UPDATE "user" SET "phoneNumberVerified" = true WHERE id = ${id}`;
    expect((await identity.me(u.as)).user.phone).toBe(phone);
  });
});

describe("cleanAvatarChoice", () => {
  it("accepts every face on the allow-list and null", () => {
    for (const face of AVATAR_FACE_IDS) expect(cleanAvatarChoice(face)).toBe(face);
    expect(cleanAvatarChoice(null)).toBeNull();
  });

  it("refuses anything off the allow-list", () => {
    for (const bad of [
      "",
      "f00",
      "f99",
      "F01",
      " f01",
      "f01 ",
      "coach-f01",
      "../f01",
      "x".repeat(500),
    ])
      expect(() => cleanAvatarChoice(bad), bad).toThrow();
  });
});

describe("PATCH /identity/me/avatar", () => {
  it("sets, shows on me, and clears the choice", async () => {
    const u = await user("ava");
    expect((await identity.me(u.as)).user.avatarChoice).toBeNull();
    const r = await identity.saveMyAvatar({ idempotencyKey: idem(), avatarChoice: "f07" }, u.as);
    expect(r.avatarChoice).toBe("f07");
    expect((await identity.me(u.as)).user.avatarChoice).toBe("f07");
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatarChoice: null }, u.as);
    expect((await identity.me(u.as)).user.avatarChoice).toBeNull();
  });

  it("writes only the caller's row, and leaves the preferred name alone", async () => {
    const a = await user("avb");
    const b = await user("avc");
    await identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "Alpha" }, a.as);
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatarChoice: "f03" }, a.as);
    expect((await identity.me(b.as)).user.avatarChoice).toBeNull();
    expect((await identity.me(a.as)).user).toMatchObject({
      avatarChoice: "f03",
      preferredName: "Alpha",
    });
  });

  it("is the same for a member whatever academy they are in: no tenant in the write", async () => {
    const u = await user("avd");
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatarChoice: "f05" }, u.as);
    const row = await db.queryRow<{ avatarChoice: string | null }>`
      SELECT "avatarChoice" FROM "user" WHERE id = ${fromPublicId("user", u.id)}`;
    expect(row?.avatarChoice).toBe("f05");
  });

  it("a replayed key returns the first answer and writes once", async () => {
    const u = await user("ave");
    const key = idem();
    await identity.saveMyAvatar({ idempotencyKey: key, avatarChoice: "f01" }, u.as);
    const replay = await identity.saveMyAvatar({ idempotencyKey: key, avatarChoice: "f02" }, u.as);
    expect(replay.avatarChoice).toBe("f01");
    expect((await identity.me(u.as)).user.avatarChoice).toBe("f01");
  });

  it("refuses an id off the allow-list and leaves the stored one", async () => {
    const u = await user("avf");
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatarChoice: "f04" }, u.as);
    for (const bad of ["f99", "coach-f01", "<svg>", ""])
      expect(
        await code(identity.saveMyAvatar({ idempotencyKey: idem(), avatarChoice: bad }, u.as)),
      ).toBe("invalid_argument");
    expect((await identity.me(u.as)).user.avatarChoice).toBe("f04");
  });

  it("reads a stored id that left the allow-list as no choice", async () => {
    const u = await user("avg");
    await db.exec`UPDATE "user" SET "avatarChoice" = 'f98' WHERE id = ${fromPublicId("user", u.id)}`;
    expect((await identity.me(u.as)).user.avatarChoice).toBeNull();
  });
});
