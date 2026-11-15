import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
} from "./index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `alertrules-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string) {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
      if (!official) throw new Error(`no sample official with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

/*
 * ALERT RULES (board CcAlerts, the "Alert rules" button): the rules behind the alerts, read only.
 */
describe.each(AUTHORITIES)("alert rules (%s)", (authorityId) => {
  it("is a read in the alerts domain and writes nothing", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getAlertRules).toBe("alerts");
    expect(OVERSIGHT_WRITES).not.toContain("getAlertRules");
  });

  it("lists one rule per signal with a listed sentence, a cadence and the levels it raises at", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const view = await api.getAlertRules();
    expect(view.nightlyAt).toMatch(/^\d{2}:\d{2}$/);
    const listed = OVERSIGHT_TEXT_KEYS.alertRule as readonly string[];
    const signals = view.rules.map((r) => r.signal);
    expect(new Set(signals).size).toBe(signals.length);
    expect(signals).toHaveLength(12);
    for (const rule of view.rules) {
      expect(listed).toContain(rule.rule.key);
      expect(rule.levels.length).toBeGreaterThan(0);
      expect(["nightly", "live"]).toContain(rule.cadence);
      expect(rule.open).toBeGreaterThanOrEqual(0);
    }
    // The ratio rule names its tolerance, its standard and the pack it is in.
    const ratio = view.rules.find((r) => r.signal === "sessions_below_ratio")!;
    expect(ratio.rule.params).toEqual({ pct: 5 });
    expect(ratio.standardKey).toBe("health_safety.sessions_within_ratio");
    expect(ratio.packVersion).toBeTruthy();
    // Serious signals come first.
    expect(view.rules[0]!.levels[0]).toBe("serious");
    // Counts only: no academy, person or child anywhere in the answer.
    expect(JSON.stringify(view)).not.toMatch(/ATH-|"academy"|"name"/);
  });

  it("counts the open alerts of each signal as the list does, for the caller's reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const [rules, list] = await Promise.all([api.getAlertRules(), api.listAlerts({ limit: 100 })]);
    for (const rule of rules.rules)
      expect(rule.open).toBe(list.items.filter((a) => a.signal === rule.signal).length);
  });

  it("says only the safeguarding lead sees the academy of a safeguarding alert", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("safeguarding_lead");
    const rule = (await api.getAlertRules()).rules.find((r) => r.signal === "safeguarding_alert");
    expect(rule?.restrictedTo).toBe("safeguarding_lead");
  });

  it("follows what an official dismisses, and refuses a role without the alerts section", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getAlertRules();
    const list = await api.listAlerts({ limit: 100 });
    const target = list.items.find((a) => a.can.dismiss)!;
    await api.dismissAlert({
      alertId: target.id,
      reason: "other",
      note: "Handled with the academy by phone today",
      ifReturns: "next_week",
      idempotencyKey: key(),
    });
    const after = await api.getAlertRules();
    const open = (v: typeof before) => v.rules.find((r) => r.signal === target.signal)!.open;
    expect(open(after)).toBe(open(before) - 1);

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect(open(await api.getAlertRules())).toBe(open(before));

    await signInAs("analyst");
    const denied = await failure(() => api.getAlertRules());
    expect(isApiError(denied, "permission_denied") || isApiError(denied, "not_found")).toBe(true);
  });
});
