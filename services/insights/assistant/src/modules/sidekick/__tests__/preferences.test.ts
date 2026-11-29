import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config, settings } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";
import { readPreferences } from "../actions/preferences";

/*
 * The Sidekick settings drawer and answer preferences (plan ai-full-scope §4): the drawer is
 * not_found while `ai.sidekick.settings` is off; its tabs are the server's answer (Academy only
 * for whoever may edit the academy's AI settings, History only with saved conversations); the
 * preferences are validated user settings, read per turn only while `ai.preferences` is on.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: TestWorld;
let mona: AuthData;

const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: A.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const setPrefs = (who: AuthData, p: Record<string, unknown>) =>
  assistant.setAiPreferences({ idempotencyKey: idem(), ...p }, { authData: who });

beforeAll(async () => {
  A = await buildTestWorld("aiprefs");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: A.owner },
  );
  mona = A.guardianAuth(newPublicId("user"), "Mona");
});

describe("Sidekick settings (flag-off path)", () => {
  it("ai.sidekick.settings off: the drawer and its writes answer not_found", async () => {
    await expect(assistant.sidekickSettings({ authData: A.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(setPrefs(A.owner, { tone: "formal" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("ai.preferences off: nothing is read for the turn (the system text stays as before)", async () => {
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: "ai.preferences.tone", value: "formal" },
      { authData: mona },
    );
    expect(await readPreferences(mona)).toBeNull();
  });
});

describe("Sidekick settings (on)", () => {
  beforeAll(() => flag("ai.sidekick.settings", true));

  it("tabs come from the server: Academy for owners, History with saved conversations", async () => {
    const owner = await assistant.sidekickSettings({ authData: A.owner });
    expect(owner.tabs).toEqual(["me", "academy", "usage"]);
    expect(owner).toMatchObject({ preferences: null, dictation: null, suggestHints: null });
    const coach = await assistant.sidekickSettings({ authData: A.coach });
    expect(coach.tabs).toEqual(["me", "usage"]);
    expect((await assistant.sidekickSettings({ authData: mona })).guardian).toBe(true);
    await flag("ai.threads", true);
    try {
      expect((await assistant.sidekickSettings({ authData: A.coach })).tabs).toEqual([
        "me",
        "usage",
        "history",
      ]);
    } finally {
      await flag("ai.threads", null);
    }
  });

  it("a preference whose flag is off is refused", async () => {
    await expect(setPrefs(A.coach, { tone: "formal" })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(setPrefs(A.coach, { dictation: false })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(setPrefs(A.coach, { suggestHints: false })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("validates each value and keeps it per person; the turn reads it", async () => {
    await flag("ai.preferences", true);
    await flag("ai.dictation", true);
    try {
      await expect(setPrefs(A.coach, { tone: "rude" })).rejects.toMatchObject({
        code: "invalid_argument",
      });
      await expect(setPrefs(A.coach, { language: "fr" })).rejects.toMatchObject({
        code: "invalid_argument",
      });
      await expect(setPrefs(A.coach, {})).rejects.toMatchObject({ code: "invalid_argument" });
      const r = await setPrefs(A.coach, {
        tone: "formal",
        length: "detailed",
        language: "ar",
        dictation: false,
      });
      expect(r.preferences).toEqual({ tone: "formal", length: "detailed", language: "ar" });
      expect(r.dictation).toBe(false);
      expect(await readPreferences(A.coach)).toEqual({
        tone: "formal",
        length: "detailed",
        language: "ar",
      });
      // The owner's own preferences are untouched (the defaults).
      expect(await readPreferences(A.owner)).toEqual({
        tone: "friendly",
        length: "short",
        language: "auto",
      });
    } finally {
      await flag("ai.preferences", null);
      await flag("ai.dictation", null);
    }
  });
});
