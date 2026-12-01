import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  heartbeatDrift,
  judgeProbe,
  loadMonitoring,
  logAlertPlan,
  monitorAttributes,
  planSync,
  smokeTargets,
  validateMonitoring,
  type ApiRecord,
  type MonitoringConfig,
} from "../monitoring.mjs";

/*
 * The Better Stack monitoring config (ACA-8): the alert policy the CTO decided, a staging twin for
 * every production check, the sync plan (never deletes) and the post-deploy smoke's verdicts.
 * No network: the sync and the smoke's I/O are not run here.
 */

const cfg = loadMonitoring();
const clone = (): MonitoringConfig => JSON.parse(JSON.stringify(cfg));
const scripts = join(import.meta.dirname, "..");
const repo = join(import.meta.dirname, "..", "..", "..", "..");

describe("betterstack.json", () => {
  it("is sound", () => {
    expect(validateMonitoring(cfg)).toEqual([]);
  });

  it("confirms from 2+ regions; production pages by phone + email, staging by email + push", () => {
    expect(new Set(cfg.alertPolicy.regions).size).toBeGreaterThanOrEqual(2);
    expect(cfg.alertPolicy.confirmationPeriod).toBeGreaterThan(0);
    const api = cfg.monitors.find((m) => m.env === "prod" && m.key === "api")!;
    const apiStaging = cfg.monitors.find((m) => m.env === "staging" && m.key === "api")!;
    expect(monitorAttributes(api, cfg.alertPolicy)).toMatchObject({ call: true, email: true });
    expect(monitorAttributes(apiStaging, cfg.alertPolicy)).toMatchObject({
      call: false,
      sms: false,
      email: true,
      push: true,
    });
  });

  it("every production check has a staging twin on a staging host", () => {
    const prod = cfg.monitors.filter((m) => m.env === "prod");
    expect(prod.length).toBeGreaterThanOrEqual(8);
    for (const m of prod) {
      const twin = cfg.monitors.find((x) => x.env === "staging" && x.key === m.key);
      expect(twin, m.key).toBeDefined();
      expect(twin!.url).toMatch(/staging\.|academorix\.online/);
    }
  });

  it("catches a missing twin, a staging host in prod and a weaker alert policy", () => {
    const noTwin = clone();
    noTwin.monitors = noTwin.monitors.filter((m) => !(m.env === "staging" && m.key === "api"));
    expect(validateMonitoring(noTwin)).toContain("prod/api: no staging twin");

    const crossed = clone();
    crossed.monitors.find((m) => m.env === "prod" && m.key === "web")!.url =
      "https://staging.academorix.com/x";
    expect(validateMonitoring(crossed).join()).toMatch(/must not point at a staging host/);

    const oneRegion = clone();
    oneRegion.alertPolicy.regions = ["eu"];
    oneRegion.alertPolicy.notify.prod.call = false;
    oneRegion.alertPolicy.notify.staging.call = true;
    const errs = validateMonitoring(oneRegion).join("\n");
    expect(errs).toMatch(/at least 2 regions/);
    expect(errs).toMatch(/phone call and email/);
    expect(errs).toMatch(/email and push only/);
  });

  it("names the heartbeats' Encore secrets, which the services declare", () => {
    for (const h of cfg.heartbeats) {
      const out = spawnSync("git", ["grep", "-l", `secret("${h.secret}")`, "--", "services"], {
        cwd: repo,
        encoding: "utf8",
      });
      expect(out.stdout.trim(), h.secret).not.toBe("");
    }
  });
});

describe("log alerts", () => {
  it("page the on-call when an account-erased subscriber gives up (ACA-2557)", () => {
    const plan = logAlertPlan(cfg).filter(
      (a) => a.message === "identity.account_erased_dead_letter",
    );
    expect(plan.map((a) => a.env).sort()).toEqual(["prod", "staging"]);
    expect(plan.find((a) => a.env === "prod")).toMatchObject({
      level: "error",
      threshold: 1,
      runbook: "apps/academorix/docs/src/internal/runbooks/incident.md",
      notify: { call: true, email: true },
    });
    expect(plan.find((a) => a.env === "staging")).toMatchObject({
      notify: { call: false, email: true },
    });
    expect(
      readFileSync(
        join(repo, "apps", "academorix", "docs", "src", "internal", "runbooks", "incident.md"),
        "utf8",
      ),
    ).toMatch(/identity\.account_erased_dead_letter/);
  });

  it("page the same named on-call when the hourly erase sweep cannot erase an account (ACA-2557)", () => {
    const plan = logAlertPlan(cfg);
    const sweep = plan.filter((a) => a.message === "identity.account_erase_failed");
    const deadLetter = plan.filter((a) => a.message === "identity.account_erased_dead_letter");
    expect(sweep.map((a) => `${a.env}/${a.level}`).sort()).toEqual(["prod/error", "staging/error"]);
    for (const env of ["prod", "staging"] as const) {
      const ours = sweep.find((a) => a.env === env);
      const theirs = deadLetter.find((a) => a.env === env);
      expect(ours?.onCall).toBe(cfg.alertPolicy.onCall);
      expect(ours?.onCall).toBe(theirs?.onCall);
      expect(ours?.notify).toEqual(theirs?.notify);
      expect(ours).toMatchObject({
        threshold: 1,
        runbook: "apps/academorix/docs/src/internal/runbooks/incident.md",
      });
    }
    expect(cfg.alertPolicy.onCall).toBe("owner");
    expect(
      readFileSync(
        join(repo, "apps", "academorix", "docs", "src", "internal", "runbooks", "incident.md"),
        "utf8",
      ),
    ).toMatch(/identity\.account_erase_failed/);
  });

  it("safeguarding routing pages through the Pub/Sub canary heartbeat, not a log alert (ACA-2933 r2)", () => {
    // A log alert pages nobody until the backend's logs reach Better Stack; the heartbeat does.
    expect((cfg.logAlerts ?? []).map((a) => a.message)).not.toContain(
      "safety.dsl_rota_routing_delayed",
    );
    const canary = cfg.heartbeats.find((h) => h.secret === "BetterStackHeartbeatPubsubCanary");
    expect(canary).toMatchObject({ period: 300, grace: 600 });
    const source = readFileSync(
      join(repo, "services", "platform", "config", "pubsub-canary.ts"),
      "utf8",
    );
    expect(source).toContain("safety.dslRotaDeliveryHealth()");
    expect(source).toContain("canaryPingDecision(");
    expect(
      readFileSync(
        join(repo, "apps", "academorix", "docs", "src", "internal", "runbooks", "incident.md"),
        "utf8",
      ),
    ).toMatch(/canary down: check the DSL rota first/i);
  });

  it("the services log the line the alert matches", () => {
    for (const a of cfg.logAlerts ?? []) {
      const out = spawnSync("git", ["grep", "-l", "-F", `"${a.message}"`, "--", "services"], {
        cwd: repo,
        encoding: "utf8",
      });
      expect(out.stdout.trim(), a.message).not.toBe("");
    }
  });

  it("catches a missing twin, a bad level, no threshold and a missing runbook", () => {
    const bad = clone();
    bad.logAlerts = (bad.logAlerts ?? []).filter((a) => a.env === "prod");
    expect(validateMonitoring(bad)).toContain(
      "log prod/account-erased-dead-letter: no staging twin",
    );

    const worse = clone();
    for (const a of worse.logAlerts ?? [])
      Object.assign(a, {
        level: "info",
        threshold: 0,
        runbook: "apps/academorix/docs/src/internal/runbooks/none-such.md",
      });
    const errs = validateMonitoring(worse).join("\n");
    expect(errs).toMatch(/level must be one of error, warn/);
    expect(errs).toMatch(/threshold must be a whole number/);
    expect(errs).toMatch(/none-such\.md does not exist/);
  });

  it("catches a log alert that pages someone else, or no named on-call at all", () => {
    const other = clone();
    for (const a of other.logAlerts ?? [])
      if (a.key === "account-erase-failed" && a.env === "prod") a.onCall = "someone-else";
    const errs = validateMonitoring(other);
    expect(errs).toContain(
      "log prod/account-erase-failed: onCall must name the on-call person alertPolicy.onCall names",
    );
    expect(errs).toContain(
      "log staging/account-erase-failed: the twin must match the same message and level and page the same on-call",
    );

    const nobody = clone();
    nobody.alertPolicy.onCall = " ";
    expect(validateMonitoring(nobody)).toContain(
      "alertPolicy.onCall: name the on-call person every alert pages",
    );
  });
});

describe("sync plan", () => {
  const rec = (id: string, attributes: Record<string, unknown>): ApiRecord => ({ id, attributes });

  it("creates what is missing, updates drift, leaves matches and never deletes", () => {
    const api = cfg.monitors.find((m) => m.env === "prod" && m.key === "api")!;
    const web = cfg.monitors.find((m) => m.env === "prod" && m.key === "web")!;
    const existing = [
      rec("1", monitorAttributes(api, cfg.alertPolicy)),
      rec("2", { ...monitorAttributes(web, cfg.alertPolicy), confirmation_period: 0, call: false }),
      rec("3", { url: "https://old.academorix.com", pronounceable_name: "Academorix old" }),
      rec("4", { url: "https://figentra.com", pronounceable_name: "figentra.com" }),
    ];
    const { steps, unmanaged } = planSync(cfg, existing);
    expect(steps.find((s) => s.name === api.name)).toEqual({
      action: "ok",
      id: "1",
      name: api.name,
    });
    expect(steps.find((s) => s.name === web.name)).toEqual({
      action: "update",
      id: "2",
      name: web.name,
      changes: { confirmation_period: cfg.alertPolicy.confirmationPeriod, call: true },
    });
    const creates = steps.filter((s) => s.action === "create");
    expect(creates).toHaveLength(cfg.monitors.length - 2);
    expect(steps.map((s) => s.action)).not.toContain("delete");
    // Another product's monitor is not ours to list; an Academorix one outside the config is.
    expect(unmanaged).toEqual([
      { id: "3", name: "Academorix old", url: "https://old.academorix.com" },
    ]);
  });

  it("compares regions as a set", () => {
    const api = cfg.monitors.find((m) => m.env === "prod" && m.key === "api")!;
    const want = monitorAttributes(api, cfg.alertPolicy);
    const shuffled = { ...want, regions: [...(want.regions as string[])].reverse() };
    const step = planSync(cfg, [rec("1", shuffled)], { env: "prod" }).steps.find(
      (s) => s.name === api.name,
    );
    expect(step?.action).toBe("ok");
  });

  it("one environment only with --env", () => {
    const { steps } = planSync(cfg, [], { env: "staging" });
    expect(
      steps.every((s) => s.action === "create" && String(s.attributes.url).match(/staging|online/)),
    ).toBe(true);
  });

  it("reports missing heartbeats and a changed period", () => {
    const [first, second] = cfg.heartbeats;
    const drift = heartbeatDrift(cfg, [
      rec("h1", { name: first!.name, period: first!.period, grace: first!.grace }),
      rec("h2", { name: second!.name, period: 60, grace: second!.grace }),
    ]);
    expect(drift.map((d) => d.name)).toEqual([
      second!.name,
      ...cfg.heartbeats.slice(2).map((h) => h.name),
    ]);
    expect(drift[1]!.problem).toBe("missing");
  });
});

describe("post-deploy smoke", () => {
  it("the backend smoke probes the API checks of one environment", () => {
    const t = smokeTargets(cfg, "prod", ["api"]);
    expect(t.map((m) => m.key).sort()).toEqual(["api", "api-deep", "pubsub", "sign-in"]);
    expect(t.every((m) => m.env === "prod")).toBe(true);
    expect(() => smokeTargets(cfg, "dev")).toThrow(/env must be/);
    expect(() => smokeTargets(cfg, "prod", ["mobile"])).toThrow(/unknown surface/);
  });

  it("judges a probe the way the monitor does", () => {
    const by = (key: string) => cfg.monitors.find((m) => m.env === "prod" && m.key === key)!;
    expect(judgeProbe(by("web"), 200)).toBeNull();
    expect(judgeProbe(by("web"), 503)).toBe("status 503");
    expect(judgeProbe(by("sign-in"), 200, '{"ok":true}')).toBeNull();
    expect(judgeProbe(by("api-deep"), 200, '{"ok":false}')).toMatch(/no "ok":true/);
    expect(judgeProbe(by("pubsub"), 200, '{"ok":true,"status":"ok"}')).toBeNull();
    expect(judgeProbe(by("pubsub"), 503, '{"ok":false,"status":"degraded"}')).toBe("status 503");
    expect(judgeProbe(by("sites"), 404)).toBeNull();
    expect(judgeProbe(by("sites"), 200)).toMatch(/want 404/);
  });

  it("the CLI refuses an unknown environment before any request", () => {
    const r = spawnSync(process.execPath, [join(scripts, "post-deploy-smoke.mjs"), "dev"], {
      encoding: "utf8",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/env must be one of prod, staging/);
  });

  it("the deploy workflows run it after a production deploy", () => {
    for (const wf of ["backend.yml", "frontends.yml"]) {
      const text = readFileSync(join(repo, ".github", "workflows", wf), "utf8");
      expect(text, wf).toMatch(/name: Post-deploy smoke/);
      expect(text, wf).toMatch(
        /node infra\/platform\/scripts\/post-deploy-smoke\.mjs "\$SMOKE_ENV"/,
      );
      expect(text, wf).toMatch(/SMOKE_ENV: prod|DEPLOY_TARGET == 'prod'/);
    }
  });

  it("the sync refuses to run without a token", () => {
    const r = spawnSync(process.execPath, [join(scripts, "betterstack-sync.mjs")], {
      encoding: "utf8",
      env: { ...process.env, BETTERSTACK_API_TOKEN: "" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/BETTERSTACK_API_TOKEN/);
  });
});
