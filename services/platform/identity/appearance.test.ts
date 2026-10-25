import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity, settings } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { db } from "./db";

/*
 * Spec 043, requirement 8.7: a member's Appearance Preference is stored per user (a new device
 * inherits it), only the caller's own row is read or written, writes are idempotent.
 */

async function user(tag: string) {
  const u = await identity.createUser({
    email: `${testSlug(tag)}@example.test`,
    name: `${tag} user`,
    password: null,
    givenName: tag,
    familyName: "User",
  });
  return { authData: authAs({ userID: u.userId, tenantID: null, grants: [] }) };
}

describe("appearance preference", () => {
  it("is null until saved, then follows the member (appearance-synced)", async () => {
    const me = await user("apa");
    expect((await identity.myAppearance(me)).appearance).toBeNull();
    const saved = await identity.saveMyAppearance(
      { idempotencyKey: idem(), mode: "light", preset: "coral", textSize: "lg" },
      me,
    );
    expect(saved.appearance).toMatchObject({ mode: "light", preset: "coral", textSize: "lg" });
    // "Device B": a fresh read with the same user.
    expect((await identity.myAppearance(me)).appearance).toMatchObject({ preset: "coral" });
  });

  it("partial update keeps the other fields", async () => {
    const me = await user("apb");
    await identity.saveMyAppearance(
      { idempotencyKey: idem(), mode: "dark", preset: "mint", textSize: "sm" },
      me,
    );
    const r = await identity.saveMyAppearance({ idempotencyKey: idem(), textSize: "xl" }, me);
    expect(r.appearance).toMatchObject({ mode: "dark", preset: "mint", textSize: "xl" });
  });

  it("refuses unknown values (and upstream preset names)", async () => {
    const me = await user("apc");
    for (const bad of [{ mode: "sepia" }, { preset: "netflix" }, { textSize: "huge" }]) {
      let c = "ok";
      try {
        await identity.saveMyAppearance({ idempotencyKey: idem(), ...bad }, me);
      } catch (e) {
        c = (e as { code: string }).code;
      }
      expect(c).toBe("invalid_argument");
    }
  });

  it("is per user: one member's save never shows for another", async () => {
    const a = await user("apd");
    const b = await user("ape");
    await identity.saveMyAppearance(
      { idempotencyKey: idem(), preset: "ink", mode: "light", textSize: "md" },
      a,
    );
    expect((await identity.myAppearance(b)).appearance).toBeNull();
  });

  it("a replayed key returns the first answer", async () => {
    const me = await user("apf");
    const key = idem();
    const first = await identity.saveMyAppearance(
      { idempotencyKey: key, preset: "sky", mode: "light", textSize: "md" },
      me,
    );
    const replay = await identity.saveMyAppearance(
      { idempotencyKey: key, preset: "sky", mode: "light", textSize: "md" },
      me,
    );
    expect(replay).toEqual(first);
    // CXF-009: the same key with a different body is refused, never silently replayed.
    await expect(
      identity.saveMyAppearance({ idempotencyKey: key, preset: "mint", mode: "light", textSize: "md" }, me),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect((await identity.myAppearance(me)).appearance?.preset).toBe("sky");
  });
});

describe("appearance preference — stored as settings keys (spec 049)", () => {
  it("moves a former user_preferences row on first read, then drops it", async () => {
    const me = await user("apg");
    const uid = fromPublicId("user", me.authData.userID);
    await db.exec`
      INSERT INTO user_preferences (user_id, mode, preset, text_size, updated_at)
      VALUES (${uid}, 'dark', 'mint', 'lg', now())`;
    const r = await identity.myAppearance(me);
    expect(r.appearance).toMatchObject({ mode: "dark", preset: "mint", textSize: "lg" });
    expect(
      await db.queryRow`SELECT 1 AS one FROM user_preferences WHERE user_id = ${uid}`,
    ).toBeNull();
    // A second read is served from settings alone.
    expect((await identity.myAppearance(me)).appearance).toMatchObject({ preset: "mint" });
  });

  it("stores each saved field as the caller's own user-scope value", async () => {
    const me = await user("aph");
    await identity.saveMyAppearance({ idempotencyKey: idem(), preset: "coral" }, me);
    const { entries } = await settings.userValuesInternal(
      { keys: ["appearance.mode", "appearance.preset"] },
      me,
    );
    expect(entries).toMatchObject([
      { key: "appearance.mode", value: "system", stored: false },
      { key: "appearance.preset", value: "coral", stored: true },
    ]);
  });
});
