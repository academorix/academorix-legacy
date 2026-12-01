import { test } from "node:test";
import assert from "node:assert/strict";

import {
  decide,
  loadFaults,
  matchFault,
  retryRun,
} from "../../src/core/scripts/ci/machine-fault-retry.script.mjs";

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
    // ACA-1991: e2e run 44748744029, console 1/4 (academorix-ci-2) and console 4/4 (academorix-ci-b2-1)
    "playwright-webserver-port-in-use":
      "Error: http://localhost:4200 is already used, make sure that nothing is running on the port/url or set reuseExistingServer:true in config.webServer.",
    "port-in-use": "##[error]port 4006 is already in use by another process",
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

/** A stub of the GitHub API: one run, its jobs and logs; records every call. */
function stubGh(attempt, jobs, previous = []) {
  const calls = [];
  const json = (v) => ({ json: async () => v, text: async () => JSON.stringify(v) });
  const gh = async (path, init = {}) => {
    calls.push(`${init.method ?? "GET"} ${path}`);
    if (/^\/actions\/runs\/\d+$/.test(path))
      return json({ name: "backend", run_number: 7, run_attempt: attempt, html_url: "u" });
    const a = path.match(/\/attempts\/(\d+)\/jobs\?/);
    if (a) return json({ jobs: Number(a[1]) === attempt ? jobs : previous });
    const m = path.match(/^\/actions\/jobs\/(\d+)\/logs$/);
    if (m)
      return {
        text: async () => [...jobs, ...previous].find((j) => String(j.id) === m[1]).logText,
      };
    return json({});
  };
  return { gh, calls };
}

test("several machine-fault jobs and one real failure: ONE re-run call for the whole run", async () => {
  const jobs = [
    {
      id: 1,
      name: "shard 1",
      conclusion: "failure",
      logText: "Something went wrong, self-installer exits with code 1",
    },
    {
      id: 2,
      name: "shard 2",
      conclusion: "failure",
      logText: "dialing daemon: context deadline exceeded",
    },
    { id: 3, name: "shard 3", conclusion: "failure", logText: "Error: Test timed out in 5000ms." },
    { id: 4, name: "shard 4", conclusion: "success", logText: "" },
  ];
  const { gh, calls } = stubGh(1, jobs);
  const { lines } = await retryRun(42, { gh, faults });
  const posts = calls.filter((c) => c.startsWith("POST"));
  assert.deepEqual(posts, ["POST /actions/runs/42/rerun-failed-jobs"]);
  assert.ok(lines.some((l) => l.includes("machine fault, retried once: `shard 1`")));
  assert.ok(lines.some((l) => l.includes("machine fault, retried once: `shard 2`")));
  assert.ok(
    lines.some((l) => l.includes("REAL failure, ran again with them") && l.includes("shard 3")),
  );
});

test("only real failures: no re-run call at all", async () => {
  const jobs = [{ id: 1, name: "verify", conclusion: "failure", logText: "error TS2345" }];
  const { gh, calls } = stubGh(1, jobs);
  await retryRun(43, { gh, faults });
  assert.equal(calls.filter((c) => c.startsWith("POST")).length, 0);
});

test("attempt 2: never re-runs, even for a listed fault", async () => {
  const jobs = [
    {
      id: 1,
      name: "shard 1",
      conclusion: "failure",
      logText: "dialing daemon: context deadline exceeded",
    },
  ];
  const { gh, calls } = stubGh(2, jobs);
  const { lines } = await retryRun(44, { gh, faults });
  assert.equal(calls.filter((c) => c.startsWith("POST")).length, 0);
  assert.ok(lines.some((l) => l.includes("failed again")));
});

test("attempt 2: a job with no listed fault that passed only now is flaky, and the retry job ends red", async () => {
  const previous = [
    {
      id: 11,
      name: "shard 1",
      conclusion: "failure",
      logText: "dialing daemon: context deadline exceeded",
    },
    { id: 13, name: "shard 3", conclusion: "failure", logText: "Error: Test timed out in 5000ms." },
  ];
  const jobs = [
    { id: 21, name: "shard 1", conclusion: "success", run_attempt: 2, logText: "" },
    { id: 23, name: "shard 3", conclusion: "success", run_attempt: 2, logText: "" },
  ];
  const { gh, calls } = stubGh(2, jobs, previous);
  const { lines, red } = await retryRun(45, { gh, faults });
  assert.equal(red, true);
  assert.ok(lines.some((l) => l.includes("flaky") && l.includes("shard 3")));
  assert.ok(!lines.some((l) => l.includes("flaky") && l.includes("shard 1")));
  assert.equal(calls.filter((c) => c.startsWith("POST")).length, 0);
});

test("attempt 2: a machine-fault job that passed now is not flaky; the run stays green", async () => {
  const previous = [
    {
      id: 11,
      name: "shard 1",
      conclusion: "failure",
      logText: "dialing daemon: context deadline exceeded",
    },
  ];
  const jobs = [{ id: 21, name: "shard 1", conclusion: "success", run_attempt: 2, logText: "" }];
  const { gh } = stubGh(2, jobs, previous);
  const { red } = await retryRun(46, { gh, faults });
  assert.equal(red, false);
});

test("a port held by another process is a machine fault only when no test ran (ACA-1991)", () => {
  const port = "##[error]port 4006 is already in use by another process";
  const web =
    "Error: http://localhost:4200 is already used, make sure that nothing is running on the port/url or set reuseExistingServer:true in config.webServer.";
  assert.equal(
    matchFault(`${web}\nError: ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`, faults)?.id,
    "playwright-webserver-port-in-use",
  );
  assert.equal(
    matchFault(`${port}\n##[error]Process completed with exit code 1.`, faults)?.id,
    "port-in-use",
  );
  // The same port line next to a real test failure: real, never retried.
  const failed = [
    "##[error]  1) [console] › console/rsvp.test.ts:11:3 › RSVP status (owner) › RSVP status shown on session detail ",
    "  2 failed",
    "  74 passed (5.9m)",
  ].join("\n");
  for (const line of [port, web]) {
    assert.equal(matchFault(`${line}\n${failed}`, faults), null, line);
    assert.deepEqual(
      decide(1, [{ name: "e2e console (3/4)", log: `${line}\n${failed}` }], faults).map(
        (x) => x.action,
      ),
      ["real-failure"],
    );
  }
  assert.equal(
    matchFault(`${port}\n Tests  1 failed | 227 passed (228)`, faults),
    null,
    "a vitest failure too",
  );
});
