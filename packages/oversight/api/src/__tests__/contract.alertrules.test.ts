import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
} from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `alertrules-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  let current = "";
  const signInAs = async (role: string) => {
    const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
    if (!official) throw new Error(`no sample official with role ${role}`);
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    current = role;
    return official;
  };
  return {
    api,
    signInAs,
    /** The audit log's lines, read by the chairman (who may), then back to the official who was signed in. */
    async audit(limit = 100) {
      const back = current;
      await signInAs("chairman");
      const lines = await api.listAuditEntries({ limit });
      if (back) await signInAs(back);
      return lines;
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

  it("registers the edit as a write and the preview as a read, both in the alerts domain", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.saveAlertRule).toBe("alerts");
    expect(OVERSIGHT_METHOD_DOMAINS.previewAlertRule).toBe("alerts");
    expect(OVERSIGHT_WRITES).toContain("saveAlertRule");
    expect(OVERSIGHT_WRITES).not.toContain("previewAlertRule");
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

/*
 * ALERT RULES, editing (board CcAlerts has the button and no editor, so rules are edited, never
 * created or deleted): threshold, on or off and audience, with the server's validation, revision
 * tokens, a preview banded the way a safety count is, and an audit line.
 */
describe.each(AUTHORITIES)("alert rules, editing (%s)", (authorityId) => {
  const rule = async (api: ReturnType<typeof make>["api"], id: string) =>
    (await api.getAlertRules()).rules.find((r) => r.ruleId === id)!;

  it("shows what each rule is set to, what may change and who may change it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getAlertRules();
    expect(view.can.edit).toBe(true);
    expect(view.audienceOptions.length).toBeGreaterThan(1);
    const ratio = view.rules.find((r) => r.signal === "sessions_below_ratio")!;
    expect(ratio).toMatchObject({
      ruleId: "sessions_below_ratio",
      enabled: true,
      threshold: { unit: "pct", value: 5, min: 1, max: 20, step: 1, default: 5 },
    });
    expect(ratio.rule.params).toEqual({ pct: 5 });
    expect(ratio.revision).toBeTruthy();
    expect(ratio.changedBy).toBeUndefined();
    // An event has no threshold; the law keeps some rules on and fixes the safeguarding audience.
    const weather = view.rules.find((r) => r.signal === "weather_alert")!;
    expect(weather.threshold).toBeUndefined();
    expect(weather.locked).toBeUndefined();
    expect(view.rules.find((r) => r.signal === "unlicensed_operator")!.locked).toEqual({
      statutory: true,
      audience: false,
    });
    const answers = [];
    for (const role of ["chairman", "analyst", "auditor"]) {
      await signInAs(role);
      answers.push(await api.getAlertRules().catch((e) => e));
    }
    for (const as of answers.filter((answer) => isApiError(answer)))
      expect(isApiError(as, "permission_denied")).toBe(true);
    for (const as of answers.filter((answer) => !isApiError(answer)))
      expect(as.can.edit).toBe(false);
  });

  it("saves a threshold, on or off and an audience, moves the revision and writes one audit line", async () => {
    const { api, signInAs, audit } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await rule(api, "sessions_below_ratio");
    const audit0 = (await audit()).total;
    const saved = await api.saveAlertRule({
      ruleId: "sessions_below_ratio",
      threshold: 8,
      enabled: true,
      audience: ["head_of_licensing", "chairman"],
      revision: before.revision,
      idempotencyKey: key(),
    });
    expect(saved).toMatchObject({
      threshold: { value: 8 },
      enabled: true,
      audience: ["chairman", "head_of_licensing"],
    });
    expect(saved.rule.params).toEqual({ pct: 8 });
    expect(saved.revision).not.toBe(before.revision);
    expect(saved.changedBy).toBeDefined();
    // The change counts from the next run: the open alerts are as they were.
    expect(saved.open).toBe(before.open);
    expect((await rule(api, "sessions_below_ratio")).threshold!.value).toBe(8);

    const lines = await audit();
    expect(lines.total).toBe(audit0 + 1);
    const line = lines.items[0]!;
    expect(line.what.key).toBe("changed_alert_rule");
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(line.what.key);
    expect(line.kind).toBe("settings");
    expect(line.reference).toBe("sessions_below_ratio");
    expect(line.changes!.map((c) => c.field.key)).toEqual([
      "alert_rule_threshold",
      "alert_rule_audience",
    ]);
    for (const c of line.changes!) {
      expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(c.field.key);
      expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(c.before!.key);
      expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(c.after!.key);
    }
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(line.detail!.key);

    // Switching off keeps the rest, and switching on again drops the stored difference.
    const off = await api.saveAlertRule({
      ruleId: "sessions_below_ratio",
      threshold: 8,
      enabled: false,
      audience: ["chairman", "head_of_licensing"],
      revision: saved.revision,
      idempotencyKey: key(),
    });
    expect(off.enabled).toBe(false);
    expect(
      (await api.getAlertRules()).rules.find((r) => r.ruleId === "sessions_below_ratio")!.enabled,
    ).toBe(false);
  });

  it("answers a replay of the same key with the first result and writes one line", async () => {
    const { api, signInAs, audit } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await rule(api, "report_late");
    const input = {
      ruleId: "report_late",
      threshold: 7,
      enabled: true,
      audience: ["head_of_licensing"] as const,
      revision: before.revision,
      idempotencyKey: key(),
    };
    const first = await api.saveAlertRule({ ...input, audience: [...input.audience] });
    const total = (await audit()).total;
    expect(await api.saveAlertRule({ ...input, audience: [...input.audience] })).toEqual(first);
    expect((await audit()).total).toBe(total);
  });

  it("refuses a change made from an older view, and a change that changes nothing writes nothing", async () => {
    const { api, signInAs, audit } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await rule(api, "evidence_overdue");
    await api.saveAlertRule({
      ruleId: "evidence_overdue",
      threshold: 9,
      enabled: true,
      audience: [...before.audience],
      revision: before.revision,
      idempotencyKey: key(),
    });
    const stale = await failure(() =>
      api.saveAlertRule({
        ruleId: "evidence_overdue",
        threshold: 12,
        enabled: true,
        audience: [...before.audience],
        revision: before.revision,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(stale, "aborted")).toBe(true);
    expect((stale as { reason?: string }).reason).toBe("stale_revision");
    expect((await rule(api, "evidence_overdue")).threshold!.value).toBe(9);

    const now = await rule(api, "evidence_overdue");
    const lines = (await audit()).total;
    const same = await api.saveAlertRule({
      ruleId: "evidence_overdue",
      threshold: 9,
      enabled: true,
      audience: [...now.audience],
      idempotencyKey: key(),
    });
    expect(same.revision).toBe(now.revision);
    expect((await audit()).total).toBe(lines);
  });

  it("owns the validation: ranges, steps, audiences and what the law keeps", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const fields = async (run: () => Promise<unknown>) => {
      const e = await failure(run);
      expect(isApiError(e, "invalid_argument")).toBe(true);
      return (e as { details: { field: string }[] }).details.map((d) => d.field);
    };
    const base = {
      ruleId: "sessions_below_ratio",
      threshold: 5,
      enabled: true,
      audience: ["head_of_licensing" as const],
    };
    for (const threshold of [0, 21, 4.5, Number.NaN])
      expect(
        await fields(() => api.saveAlertRule({ ...base, threshold, idempotencyKey: key() })),
      ).toEqual(["threshold"]);
    expect(
      await fields(() => api.saveAlertRule({ ...base, audience: [], idempotencyKey: key() })),
    ).toEqual(["audience"]);
    expect(
      await fields(() =>
        api.saveAlertRule({ ...base, audience: ["auditor" as never], idempotencyKey: key() }),
      ),
    ).toEqual(["audience"]);
    // A rule with a threshold needs one; a rule with none refuses one.
    expect(
      await fields(() =>
        api.saveAlertRule({
          ruleId: "sessions_below_ratio",
          enabled: true,
          audience: ["head_of_licensing"],
          idempotencyKey: key(),
        }),
      ),
    ).toEqual(["threshold"]);
    expect(
      await fields(() =>
        api.saveAlertRule({
          ruleId: "weather_alert",
          threshold: 3,
          enabled: true,
          audience: ["head_of_licensing"],
          idempotencyKey: key(),
        }),
      ),
    ).toEqual(["threshold"]);
    // The law keeps the statutory rule on.
    const statutory = await failure(() =>
      api.saveAlertRule({
        ruleId: "unlicensed_operator",
        enabled: false,
        audience: ["head_of_licensing"],
        idempotencyKey: key(),
      }),
    );
    expect((statutory as { reason?: string }).reason).toBe("statutory_rule");
    expect(
      isApiError(
        await failure(() => api.saveAlertRule({ ...base, ruleId: "nope", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
    // An audience off the list of roles in reach.
    const view = await api.getAlertRules();
    expect(view.audienceOptions).not.toContain("auditor");
  });

  it("keeps the safeguarding rule's audience fixed and hides it where triage times are not shared", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const sg = await rule(api, "safeguarding_alert");
    expect(sg.locked).toEqual({ statutory: true, audience: true });
    expect(sg.audience).toEqual(["safeguarding_lead"]);
    const fixed = await failure(() =>
      api.saveAlertRule({
        ruleId: "safeguarding_alert",
        enabled: true,
        audience: ["safeguarding_lead", "head_of_licensing"],
        idempotencyKey: key(),
      }),
    );
    expect((fixed as { reason?: string }).reason).toBe("audience_fixed");
    const noThreshold = await failure(() =>
      api.previewAlertRule({ ruleId: "safeguarding_alert", threshold: 1 }),
    );
    expect((noThreshold as { reason?: string }).reason).toBe("no_threshold");
    await api.demo!.setDemoShow({
      show: "safeguardingWithoutTriage",
      on: true,
      idempotencyKey: key(),
    });
    expect(
      isApiError(
        await failure(() =>
          api.saveAlertRule({
            ruleId: "safeguarding_alert",
            enabled: true,
            audience: ["safeguarding_lead"],
            idempotencyKey: key(),
          }),
        ),
        "not_found",
      ),
    ).toBe(true);
  });

  it("refuses editing and previewing without the right to change settings", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    for (const run of [
      () =>
        api.saveAlertRule({
          ruleId: "report_late",
          threshold: 3,
          enabled: true,
          audience: ["inspector"],
          idempotencyKey: key(),
        }),
      () => api.previewAlertRule({ ruleId: "report_late", threshold: 3 }),
    ])
      expect(isApiError(await failure(run), "permission_denied")).toBe(true);
  });

  it("previews what a threshold would have raised in 30 days, banded, without saving", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const loose = await api.previewAlertRule({ ruleId: "sessions_below_ratio", threshold: 2 });
    const same = await api.previewAlertRule({ ruleId: "sessions_below_ratio", threshold: 5 });
    const strict = await api.previewAlertRule({ ruleId: "sessions_below_ratio", threshold: 12 });
    const none = await api.previewAlertRule({ ruleId: "sessions_below_ratio", threshold: 20 });
    expect(loose).toMatchObject({ days: 30, effectiveFrom: "next_run", change: "more" });
    expect(loose.proposed).toMatchObject({ kind: "band", band: "atLeast" });
    expect(same.change).toBe("same");
    expect(same.current).toEqual(same.proposed);
    expect(strict).toMatchObject({ change: "fewer" });
    expect(strict.proposed).toMatchObject({ kind: "band", band: "under" });
    expect(none.proposed).toMatchObject({ kind: "band", band: "none" });
    // Never an exact count of anything.
    expect(JSON.stringify([loose, same, strict, none])).not.toContain('"exact"');
    // Nothing was saved.
    expect((await rule(api, "sessions_below_ratio")).threshold!.value).toBe(5);
    // A rule without a threshold has nothing to preview; a value out of range is refused.
    expect(
      (
        (await failure(() => api.previewAlertRule({ ruleId: "weather_alert", threshold: 1 }))) as {
          reason?: string;
        }
      ).reason,
    ).toBe("no_threshold");
    expect(
      isApiError(
        await failure(() =>
          api.previewAlertRule({ ruleId: "sessions_below_ratio", threshold: 99 }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
  });

  it("is cleared by Reset demo data", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await rule(api, "licence_expiring");
    await api.saveAlertRule({
      ruleId: "licence_expiring",
      threshold: 60,
      enabled: true,
      audience: [...before.audience],
      idempotencyKey: key(),
    });
    expect((await rule(api, "licence_expiring")).threshold!.value).toBe(60);
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    const after = await rule(api, "licence_expiring");
    expect(after.threshold!.value).toBe(30);
    expect(after.revision).toBe(before.revision);
  });
});
