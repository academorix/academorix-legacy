import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, safety, settings } from "~encore/clients";

import { authAs, idem } from "../../lib/testing";
import { flagStoreUnreachableForTest } from "../../platform/config/store";
import { forgetConsentFeatures } from "./consent-features";
import { careWorld, type CareWorld } from "./test-world";

/*
 * Owner decision D3 (21 Nov 2026): the consent centre and the console report list a kind only
 * while the feature behind it is on for the academy, answered by the server (module and
 * capability flags, the names setting). Unreadable config hides; a hidden kind keeps its answer.
 */

const ALWAYS = ["photo", "video", "medical_sharing", "data_sharing"];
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

const features = (on: boolean) =>
  Promise.all([
    flag("tenant", "marketing", on),
    flag("tenant", "video.analysis", on),
    flag("tenant", "video.skillsChallenges", on),
    flag("global", "ai.engine", on),
  ]);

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

  it("shows only photo, video, medical and data sharing while every feature is off", async () => {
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
    await flag("global", "ai.engine", true);
    expect(await kinds()).toEqual([...ALWAYS, "ai"]);
    await flag("global", "ai.engine", false);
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

  it("an unreadable config hides every optional kind (fails closed)", async () => {
    await features(true);
    await showNames(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await kinds()).toEqual(ALWAYS);
      expect((await safety.consentReport({ authData: w.admin })).visibleKinds).toEqual(ALWAYS);
    } finally {
      flagStoreUnreachableForTest(false);
    }
    expect(await kinds()).toEqual(ALL);
  });
});
