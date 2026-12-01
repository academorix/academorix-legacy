import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import { db } from "../../../infra/database";

import { cleanAvatar, cleanPreferredName } from "../actions/profile.action";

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

describe("cleanAvatar", () => {
  it("accepts a member's choices and null, in one stored shape", () => {
    expect(cleanAvatar(null)).toBeNull();
    expect(cleanAvatar({})).toBeNull();
    expect(
      cleanAvatar({ style: "flat", hair: "hijab", extras: ["season-off", "glasses-round"] }),
    ).toEqual({
      style: "flat",
      head: null,
      skin: null,
      hair: "hijab",
      expression: null,
      background: null,
      extras: ["glasses-round", "season-off"],
    });
  });

  it("refuses anything off the allow-list, and the athlete-only parts", () => {
    for (const bad of [
      "f01",
      { hair: "mohawk" },
      { skin: "s9" },
      { style: "photoreal" },
      { photo: "https://example.com/me.png" },
      { background: "coral" },
      { extras: ["kit-away"] },
      { extras: ["tone-brown", "tone-grey"] },
      { hair: "x".repeat(500) },
    ])
      expect(() => cleanAvatar(bad), JSON.stringify(bad)).toThrow();
  });
});

const FLAT = { style: "flat" } as const;
const BOB = { hair: "bob", extras: ["tone-auburn"] };

describe("PATCH /identity/me/avatar", () => {
  it("sets, shows on me, and clears the choice", async () => {
    const u = await user("ava");
    expect((await identity.me(u.as)).user.avatar).toBeNull();
    const r = await identity.saveMyAvatar({ idempotencyKey: idem(), avatar: BOB }, u.as);
    expect(r.avatar).toMatchObject({ hair: "bob", extras: ["tone-auburn"], style: null });
    expect((await identity.me(u.as)).user.avatar).toEqual(r.avatar);
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatar: null }, u.as);
    expect((await identity.me(u.as)).user.avatar).toBeNull();
  });

  it("writes only the caller's row, and leaves the preferred name alone", async () => {
    const a = await user("avb");
    const b = await user("avc");
    await identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "Alpha" }, a.as);
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatar: FLAT }, a.as);
    expect((await identity.me(b.as)).user.avatar).toBeNull();
    expect((await identity.me(a.as)).user).toMatchObject({
      avatar: { style: "flat" },
      preferredName: "Alpha",
    });
  });

  it("is the same for a member whatever academy they are in: no tenant in the write", async () => {
    const u = await user("avd");
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatar: FLAT }, u.as);
    const row = await db.queryRow<{ avatar: { style: string } | null }>`
      SELECT "avatar" FROM "user" WHERE id = ${fromPublicId("user", u.id)}`;
    expect(row?.avatar?.style).toBe("flat");
  });

  it("a replayed key returns the first answer and writes once", async () => {
    const u = await user("ave");
    const key = idem();
    await identity.saveMyAvatar({ idempotencyKey: key, avatar: FLAT }, u.as);
    const replay = await identity.saveMyAvatar({ idempotencyKey: key, avatar: BOB }, u.as);
    expect(replay.avatar?.style).toBe("flat");
    expect((await identity.me(u.as)).user.avatar?.style).toBe("flat");
  });

  it("refuses values off the allow-list and leaves the stored one", async () => {
    const u = await user("avf");
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatar: BOB }, u.as);
    for (const bad of [{ hair: "mohawk" }, { skin: "<svg>" }, { extras: ["beard-huge"] }])
      expect(await code(identity.saveMyAvatar({ idempotencyKey: idem(), avatar: bad }, u.as))).toBe(
        "invalid_argument",
      );
    expect((await identity.me(u.as)).user.avatar?.hair).toBe("bob");
  });

  it("reads an old face id as its parts, and replaces it on the first save", async () => {
    const u = await user("avg");
    const id = fromPublicId("user", u.id);
    await db.exec`UPDATE "user" SET "avatarChoice" = 'f04' WHERE id = ${id}`;
    expect((await identity.me(u.as)).user.avatar).toMatchObject({ head: "taper", hair: "hijab" });
    await identity.saveMyAvatar({ idempotencyKey: idem(), avatar: FLAT }, u.as);
    const row = await db.queryRow<{ avatarChoice: string | null }>`
      SELECT "avatarChoice" FROM "user" WHERE id = ${id}`;
    expect(row?.avatarChoice).toBeNull();
    expect((await identity.me(u.as)).user.avatar).toMatchObject({ style: "flat", hair: null });
  });

  it("reads a stored value that left the allow-list as no choice", async () => {
    const u = await user("avh");
    await db.exec`UPDATE "user" SET "avatar" = '{"hair":"retired-style"}'::jsonb
                   WHERE id = ${fromPublicId("user", u.id)}`;
    expect((await identity.me(u.as)).user.avatar).toBeNull();
  });
});
