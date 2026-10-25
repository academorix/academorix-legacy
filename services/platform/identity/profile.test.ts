import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { db } from "./db";
import { cleanPreferredName } from "./profile";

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
    const replay = await identity.saveMyProfile({ idempotencyKey: key, preferredName: "First" }, u.as);
    expect(replay.preferredName).toBe("First");
    // CXF-009: the same key with a different body is refused, never silently replayed.
    await expect(
      identity.saveMyProfile({ idempotencyKey: key, preferredName: "Second" }, u.as),
    ).rejects.toMatchObject({ code: "failed_precondition" });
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
