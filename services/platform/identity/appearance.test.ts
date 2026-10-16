import { fromPublicId } from "@academorix/db";
import { DEFAULT_APPEARANCE, MODE_PREFERENCES, TEXT_SIZES } from "@academorix/theming";
import { describe, expect, it } from "vitest";
import { identity, settings } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { db } from "./db";
import { APPEARANCE_DEFAULTS, APPEARANCE_MODES, APPEARANCE_TEXT_SIZES } from "./settings";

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
      { idempotencyKey: key, preset: "mint", mode: "light", textSize: "md" },
      me,
    );
    expect(replay).toEqual(first);
    expect((await identity.myAppearance(me)).appearance?.preset).toBe("sky");
  });

  it("is stored as the member's user-scope Setting Values, newest save time first", async () => {
    const me = await user("apg");
    const before = Date.now();
    await identity.saveMyAppearance(
      { idempotencyKey: idem(), mode: "dark", preset: "ink", textSize: "lg" },
      me,
    );
    const stored = await settings.effectiveValue({ key: "appearance.preset", scope: "user" }, me);
    expect(stored).toMatchObject({ value: "ink", source: "user", overridden: true });
    const got = (await identity.myAppearance(me)).appearance!;
    expect(Date.parse(got.updatedAt)).toBeGreaterThanOrEqual(before - 1000);
  });

  it("moves a pre-049 user_preferences row on first read, then forgets the table", async () => {
    const me = await user("aph");
    const uid = fromPublicId("user", me.authData.userID);
    await db.exec`INSERT INTO user_preferences (user_id, mode, preset, text_size, updated_at)
                  VALUES (${uid}, 'light', 'coral', 'xl', now())`;
    expect((await identity.myAppearance(me)).appearance).toMatchObject({
      mode: "light",
      preset: "coral",
      textSize: "xl",
    });
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM user_preferences WHERE user_id = ${uid}`;
    expect(left?.n).toBe(0);
    // A later save keeps working from the moved values.
    const r = await identity.saveMyAppearance({ idempotencyKey: idem(), textSize: "sm" }, me);
    expect(r.appearance).toMatchObject({ mode: "light", preset: "coral", textSize: "sm" });
  });

  it("the Setting definitions repeat the theming vocabulary exactly", () => {
    expect([...APPEARANCE_MODES]).toEqual([...MODE_PREFERENCES]);
    expect([...APPEARANCE_TEXT_SIZES]).toEqual([...TEXT_SIZES]);
    expect(APPEARANCE_DEFAULTS).toEqual(DEFAULT_APPEARANCE);
  });
});
