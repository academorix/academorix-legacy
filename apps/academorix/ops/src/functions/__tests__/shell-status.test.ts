import assert from "node:assert/strict";
import { test } from "node:test";

import { SHELL_STATUS_COLOR, shellStatus } from "../shell-status.ts";

const healthy = {
  deliveries: { failed24h: [], overdueQueued: 0, failedJobs24h: [] },
  platform: null,
  openTickets: 0,
  reviewSeed: null,
};

test("no health answer shows no status (never a claimed 'normal')", () => {
  assert.equal(shellStatus(null), null);
  assert.equal(shellStatus(undefined), null);
});

test("a clean answer is normal", () => {
  assert.equal(shellStatus(healthy), "normal");
});

test("a warning signal (overdue queue, deliveries unread) is a warning", () => {
  assert.equal(
    shellStatus({ ...healthy, deliveries: { ...healthy.deliveries, overdueQueued: 3 } }),
    "warning",
  );
  assert.equal(shellStatus({ ...healthy, deliveries: null }), "warning");
});

test("platform maintenance is its own word, ahead of other warnings", () => {
  assert.equal(shellStatus({ ...healthy, platform: { state: "maintenance" } }), "maintenance");
  assert.equal(
    shellStatus({ ...healthy, platform: { state: "maintenance" }, deliveries: null }),
    "maintenance",
  );
});

test("any failing signal wins over warnings", () => {
  assert.equal(
    shellStatus({
      ...healthy,
      platform: { state: "maintenance" },
      deliveries: { failed24h: [{ count: 2 }], overdueQueued: 1, failedJobs24h: [] },
    }),
    "failing",
  );
  assert.equal(shellStatus({ ...healthy, reviewSeed: { status: "failed" } }), "failing");
});

test("normal is success, failing is danger, the rest warn", () => {
  assert.deepEqual(SHELL_STATUS_COLOR, {
    normal: "success",
    maintenance: "warning",
    warning: "warning",
    failing: "danger",
  });
});
