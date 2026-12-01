import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BREAK_GLASS_PATH,
  defaultUntil,
  maintenanceLine,
  type MaintenanceView,
  nextSwitch,
  tryBreakGlass,
  untilIso,
} from "../maintenance-switch.ts";

/* ACA-2928: Ops > Maintenance, the page's pure part. */

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const H = 3600_000;
const off: MaintenanceView = {
  configured: true,
  on: false,
  mode: null,
  manual: null,
  auto: null,
  waiting: 0,
};

test("the end time: a time in the next 8 hours, else null; the form starts one hour out", () => {
  const local = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  assert.equal(untilIso(local(NOW + 2 * H), NOW), new Date(NOW + 2 * H).toISOString());
  assert.equal(untilIso(local(NOW + 9 * H), NOW), null);
  assert.equal(untilIso(local(NOW - H), NOW), null);
  assert.equal(untilIso("", NOW), null);
  assert.equal(untilIso(defaultUntil(NOW), NOW), new Date(NOW + H).toISOString());
});

test("the sentence: not set up, off, manual, automatic", () => {
  assert.equal(maintenanceLine({ ...off, configured: false }), "notConfigured");
  assert.equal(maintenanceLine(off), "off");
  const manual = {
    until: new Date(NOW + H).toISOString(),
    reason: "r",
    by: "Op",
    at: "",
    audited: true,
  };
  assert.equal(maintenanceLine({ ...off, on: true, mode: "manual", manual }), "onManual");
  const auto = { on: true, streak: 3, since: null, checkedAt: new Date(NOW).toISOString() };
  assert.equal(maintenanceLine({ ...off, on: true, mode: "auto", auto }), "onAuto");
});

test("the switch asked for: off while manual is on; on with an end time otherwise (also over automatic)", () => {
  const manual = {
    until: new Date(NOW + H).toISOString(),
    reason: "r",
    by: "Op",
    at: "",
    audited: true,
  };
  assert.deepEqual(
    nextSwitch(
      { ...off, on: true, mode: "manual", manual },
      { until: "", reason: "  done early  " },
      NOW,
    ),
    { on: false, reason: "done early" },
  );
  const auto = { on: true, streak: 3, since: null, checkedAt: new Date(NOW).toISOString() };
  const on = nextSwitch(
    { ...off, on: true, mode: "auto", auto },
    { until: defaultUntil(NOW), reason: "Holding it" },
    NOW,
  );
  assert.equal(on?.on, true);
  assert.equal(nextSwitch(off, { until: "", reason: "Database upgrade" }, NOW), null);
});

test("ACA-2928 w2c: only an ON refused for an unreachable API goes once more to the break-glass path", () => {
  assert.equal(BREAK_GLASS_PATH, "/ops-maintenance/break-glass");
  assert.equal(tryBreakGlass({ on: true }, "maintenance_api_unreachable"), true);
  assert.equal(tryBreakGlass({ on: false }, "maintenance_api_unreachable"), false);
  assert.equal(tryBreakGlass({ on: false }, "maintenance_off_needs_the_api"), false);
  assert.equal(tryBreakGlass({ on: true }, "operator_step_up_required"), false);
  assert.equal(tryBreakGlass({ on: true }, "HTTP 503"), false);
});
