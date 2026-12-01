import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, config, safety, settings } from "~encore/clients";

import { authAs, idem } from "#lib/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { forgetConsentFeatures } from "../listeners/consent-features.listener";
import { careWorld, type CareWorld } from "../../../__tests__/test-world";

/*
 * Owner decision D3 (21 Nov 2026): the consent centre and the console report list a kind only
 * while the feature behind it is on for the academy, answered by the server (module and
 * capability flags, the names setting, the academy's AI switch). Unreadable config hides; a
 * hidden kind keeps its answer.
 *
 * CTO ruling ACA-2588 (28 Nov 2026): the "ai" kind follows the ACADEMY's own AI switch (Settings →
 * AI, with the current notice accepted), never the platform's `ai.engine`, which only picks the
 * provider. The expectations that toggled `ai.engine` to show or hide "ai" changed for that ruling
 * only: they now toggle the academy's switch, and `ai.engine` is checked to change nothing.
 *
 * CTO ruling ACA-2584 (28 Nov 2026, FIG-88): emergency treatment and transport to fixtures moved
 * from people into the Consent Centre as kinds of their own, with no feature behind them, so they
 * are always asked (CONSENT_CENTER_KINDS order, as consent-features-rule.test.ts already says).
 * ALWAYS gained those two kinds for that ruling only (ACA-2630); every other expectation stands.
 */

const ALWAYS = [
  "photo",
  "video",
  "medical_sharing",
  "emergency_treatment",
  "transport",
  "data_sharing",
];
const ALL = [
  ...ALWAYS,
  "marketing",
  "ai",
  "video_analysis",
  "leaderboard_name",
  "skills_challenges",
];

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

let w: CareWorld;
let adam: string;
const g = () => ({ authData: w.guardian });

const flag = (layer: "tenant" | "global", key: string, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer,
      ...(layer === "tenant" ? { tenantId: w.tenantId } : {}),
      key,
      value,
      reason: "consent features test",
    },
    { authData: operator },
  );

/** The academy's own AI switch (Settings → AI), turned on with the current notice accepted. */
const academyAi = (enabled: boolean) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      enabled,
      acceptedNotice: enabled ? AI_NOTICE_VERSION : null,
      monthlyCap: null,
    },
    { authData: w.owner },
  );

const features = async (on: boolean) => {
  await Promise.all([
    flag("tenant", "marketing", on),
    flag("tenant", "video.analysis", on),
    flag("tenant", "video.skillsChallenges", on),
  ]);
  await academyAi(on);
};

const showNames = async (value: boolean) => {
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "skills.leaderboard.showNames", value },
    { authData: w.owner },
  );
  await forgetConsentFeatures(w.tenantId);
};

const kinds = async () => (await safety.consentCenter({ athleteId: adam }, g())).visibleKinds;

beforeAll(async () => {
  w = await careWorld("sfconsfeat");
  adam = w.u10.athletes[0]!;
});

afterAll(async () => {
  flagStoreUnreachableForTest(false);
  await Promise.all([
    flag("tenant", "marketing", null),
    flag("tenant", "video.analysis", null),
    flag("tenant", "video.skillsChallenges", null),
    flag("global", "ai.engine", null),
  ]);
  await academyAi(false);
  await showNames(false);
});

describe("consent kinds follow the academy's features", () => {
  it("shows every kind while every feature is on", async () => {
    await features(true);
    await showNames(true);
    expect(await kinds()).toEqual(ALL);
    const report = await safety.consentReport({ authData: w.admin });
    expect(report.visibleKinds).toHaveLength(ALL.length);
  });

  it("shows only the always-asked kinds while every feature is off", async () => {
    await features(false);
    await showNames(true);
    expect(await kinds()).toEqual(ALWAYS);
    expect((await safety.consentReport({ authData: w.admin })).visibleKinds).toEqual(ALWAYS);
  });

  it("each feature decides its own kind", async () => {
    await features(false);
    await showNames(false);
    await flag("tenant", "marketing", true);
    expect(await kinds()).toEqual([...ALWAYS, "marketing"]);
    await flag("tenant", "marketing", false);
    await academyAi(true);
    expect(await kinds()).toEqual([...ALWAYS, "ai"]);
    await academyAi(false);
    await flag("tenant", "video.analysis", true);
    expect(await kinds()).toEqual([...ALWAYS, "video_analysis"]);
    await flag("tenant", "video.analysis", false);
    await flag("tenant", "video.skillsChallenges", true);
    expect(await kinds()).toEqual([...ALWAYS, "skills_challenges"]);
  });

  it("the leaderboard name needs the skills feature and the academy showing names", async () => {
    await features(false);
    await flag("tenant", "video.skillsChallenges", true);
    await showNames(false);
    expect(await kinds()).not.toContain("leaderboard_name");
    await showNames(true);
    expect(await kinds()).toContain("leaderboard_name");
    await flag("tenant", "video.skillsChallenges", false);
    expect(await kinds()).not.toContain("leaderboard_name");
  });

  it("a hidden kind keeps its stored answer and its history is only unshown", async () => {
    await features(true);
    const on = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "marketing", granted: true },
      g(),
    );
    expect(on.current.marketing.granted).toBe(true);
    expect(on.history.some((h) => h.kind === "marketing")).toBe(true);

    await flag("tenant", "marketing", false);
    const hidden = await safety.consentCenter({ athleteId: adam }, g());
    expect(hidden.visibleKinds).not.toContain("marketing");
    expect(hidden.history.some((h) => h.kind === "marketing")).toBe(false);
    // Nothing was cleared: the answer, who and when are still stored.
    expect(hidden.current.marketing.granted).toBe(true);
    expect(hidden.current.marketing.byName).toBe(on.current.marketing.byName);
    expect(hidden.current.marketing.at).toBe(on.current.marketing.at);

    await flag("tenant", "marketing", true);
    const back = await safety.consentCenter({ athleteId: adam }, g());
    expect(back.visibleKinds).toContain("marketing");
    expect(back.current.marketing.granted).toBe(true);
    expect(back.history.filter((h) => h.kind === "marketing")).toHaveLength(1);
  });

  it("an unreadable flag store hides every flag-backed kind (fails closed)", async () => {
    await features(true);
    await showNames(true);
    flagStoreUnreachableForTest(true);
    try {
      // The academy's AI switch is a setting, not a flag: it still answers, so "ai" stays.
      expect(await kinds()).toEqual([...ALWAYS, "ai"]);
      expect((await safety.consentReport({ authData: w.admin })).visibleKinds).toEqual([
        ...ALWAYS,
        "ai",
      ]);
      await academyAi(false);
      expect(await kinds()).toEqual(ALWAYS);
    } finally {
      flagStoreUnreachableForTest(false);
    }
    await academyAi(true);
    expect(await kinds()).toEqual(ALL);
  });
});

describe("the AI kind follows the academy's AI switch, not ai.engine (ACA-2588)", () => {
  const ENGINE = [true, false, null] as const;

  it("academy AI off: families are not asked about AI, whatever ai.engine says", async () => {
    await features(false);
    await showNames(false);
    for (const engine of ENGINE) {
      await flag("global", "ai.engine", engine);
      expect(await kinds()).toEqual(ALWAYS);
      expect((await safety.consentReport({ authData: w.admin })).visibleKinds).toEqual(ALWAYS);
    }
  });

  it("academy AI on: families are asked about AI, whatever ai.engine says", async () => {
    await features(false);
    await showNames(false);
    await academyAi(true);
    for (const engine of ENGINE) {
      await flag("global", "ai.engine", engine);
      expect(await kinds()).toEqual([...ALWAYS, "ai"]);
      expect((await safety.consentReport({ authData: w.admin })).visibleKinds).toEqual([
        ...ALWAYS,
        "ai",
      ]);
    }
    await flag("global", "ai.engine", null);
  });

  it("turning academy AI off keeps a recorded AI answer; turning it on shows it again", async () => {
    await features(false);
    await academyAi(true);
    const yes = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
      g(),
    );
    expect(yes.current.ai.granted).toBe(true);

    await academyAi(false);
    const hidden = await safety.consentCenter({ athleteId: adam }, g());
    expect(hidden.visibleKinds).not.toContain("ai");
    // Nothing was cleared: the answer, who and when are still stored.
    expect(hidden.current.ai.granted).toBe(true);
    expect(hidden.current.ai.byName).toBe(yes.current.ai.byName);
    expect(hidden.current.ai.at).toBe(yes.current.ai.at);

    await academyAi(true);
    const back = await safety.consentCenter({ athleteId: adam }, g());
    expect(back.visibleKinds).toContain("ai");
    expect(back.current.ai.granted).toBe(true);
    expect(back.current.ai.at).toBe(yes.current.ai.at);
    await academyAi(false);
  });
});
