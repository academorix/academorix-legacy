import { test } from "node:test";
import assert from "node:assert/strict";

import { decide, loadFaults, matchFault } from "./machine-fault-retry.mjs";

const faults = loadFaults();

test("every listed fault matches the log line it was written from (18 Nov runs)", () => {
  const lines = {
    "encore-daemon-dial": "error: dialing daemon: context deadline exceeded",
    "encore-daemon-eof": "error: error reading from server: EOF",
    "encore-sql-container-killed":
      "error: failed to start cluster: could not start sql database as docker container: : signal: killed",
    "runner-shutdown":
      "##[error]The runner has received a shutdown signal. This can happen when the runner service is stopped",
    "pnpm-self-installer": "##[error]Something went wrong, self-installer exits with code 1",
    "apt-lock": "flock: cannot open lock file /tmp/academorix-ci-apt.lock: Permission denied",
    "playwright-browser-missing":
      "Executable doesn't exist at /home/runner1/.cache/ms-playwright/chromium-1200/chrome-linux/chrome",
  };
  for (const f of faults) assert.equal(matchFault(lines[f.id], faults)?.id, f.id, f.id);
  assert.equal(Object.keys(lines).length, faults.length, "a test line for every listed fault");
});

test("a real failure matches nothing", () => {
  for (const log of [
    "error TS2345: Argument of type 'SiteLocale' is not assignable to parameter of type 'ShareLocaleKey'.",
    "Error: Test timed out in 5000ms.",
    "expect(received).toMatch(expected)",
    "ELIFECYCLE Command failed.",
  ])
    assert.equal(matchFault(log, faults), null, log);
});

test("attempt 1: a listed fault is retried, anything else is a real failure", () => {
  const d = decide(
    1,
    [
      { name: "a", log: "dialing daemon: context deadline exceeded" },
      { name: "b", log: "error TS2345" },
    ],
    faults,
  );
  assert.deepEqual(
    d.map((x) => x.action),
    ["retry", "real-failure"],
  );
});

test("a later attempt is never retried again, only logged", () => {
  const d = decide(2, [{ name: "a", log: "dialing daemon: context deadline exceeded" }], faults);
  assert.deepEqual(
    d.map((x) => x.action),
    ["log-result"],
  );
});
