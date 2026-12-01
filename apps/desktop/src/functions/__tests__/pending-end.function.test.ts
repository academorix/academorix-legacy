// Academorix file contract:
// Purpose: the launch wiring under the CTO's launch fix: a refused keychain delete still opens the window, a hung network
//          never delays it, the marker can't loop (the third failure drops it), and nothing logged carries a value.
// Boundary: wires the real keychain, end-session and sign-out-call functions over a memory keyring, a fake network and a
//           memory data folder, the way main.ts does; Electron is never loaded.
// Runtime: node --test.
// Governing contract: functions/pending-end.function.ts; CTO desktop launch fix (29 Nov, ACA-1201).

import assert from "node:assert/strict";
import { test } from "node:test";

import { ENDING_ACCOUNT, TOKEN_ACCOUNT } from "../../constants/keychain.constant.ts";
import { settlePendingEnd, type EndDeps } from "../end-session.function.ts";
import { sessionKeychain, type SecretEntry } from "../keychain.function.ts";
import {
  errorKind,
  guardStart,
  MAX_SETTLE_FAILURES,
  openThenSettle,
  parseFailures,
  pendingEnd,
  SETTLE_FAILURES_FILE,
  SETTLE_TIMEOUT_MS,
} from "../pending-end.function.ts";
import { callDesktopSignOut, type FetchLike } from "../sign-out-call.function.ts";
import type { DataFilePort } from "../shell-state.function.ts";

const SERVICE = "app.academorix.desktop.test";
const TOKEN = "fake-token-0123456789abcdef";
const TOKEN_ID = `${SERVICE}/${TOKEN_ACCOUNT}`;
const ENDING_ID = `${SERVICE}/${ENDING_ACCOUNT}`;

/** The app's data folder, in memory. */
function memoryFiles(): { map: Map<string, string>; files: DataFilePort } {
  const map = new Map<string, string>();
  return {
    map,
    files: {
      read: async (name) => map.get(name) ?? null,
      write: async (name, text) => {
        map.set(name, text);
      },
      remove: async (name) => {
        map.delete(name);
      },
    },
  };
}

/** One computer: the keychain, the data folder and the network outlive a launch; everything else is per launch. */
function computer(opts: { refuseDelete?: boolean; network: "ok" | "hung" }) {
  const keyring = new Map<string, string>([
    [TOKEN_ID, TOKEN],
    [ENDING_ID, "1"],
  ]);
  const { map: disk, files } = memoryFiles();
  const calls: string[] = [];
  const warnings: string[] = [];
  const entry = (service: string, account: string): SecretEntry => {
    const id = `${service}/${account}`;
    return {
      getPassword: async () => keyring.get(id) ?? null,
      setPassword: async (v) => {
        keyring.set(id, v);
      },
      deleteCredential: async () => {
        if (opts.refuseDelete) throw new Error(`denied ${id}`);
        return keyring.delete(id);
      },
    };
  };
  const fetchFn: FetchLike = (url) => {
    calls.push(url);
    if (opts.network === "hung") return new Promise(() => {});
    return Promise.resolve({ status: 200, json: async () => ({}) });
  };
  /** One launch, wired as main.ts wires it; `wait` decides when the bound runs out. */
  function launch(wait: (ms: number) => Promise<void> = () => new Promise(() => {})) {
    const keychain = sessionKeychain(SERVICE, entry);
    const endDeps: EndDeps = {
      readToken: () => keychain.token.get(),
      clear: () => keychain.clear(),
      setEnding: (on) => keychain.ending.set(on),
      getEnding: () => keychain.ending.get(),
      callSignOut: (token) => callDesktopSignOut(fetchFn, "https://api.test.invalid", token),
      sleep: async () => {},
    };
    const pending = pendingEnd({
      settle: () => settlePendingEnd(endDeps),
      hasMarker: () => keychain.ending.get(),
      drop: () => keychain.clear(),
      files,
      wait,
      warn: (message) => warnings.push(message),
    });
    const events: string[] = [];
    const outcome = openThenSettle(() => events.push("window"), pending);
    return { outcome, events, pending };
  }

  return { keyring, disk, calls, warnings, launch };
}

/** Every warning is a fixed text: no token, no keychain id, no error message. */
function assertValueFree(warnings: readonly string[]): void {
  for (const w of warnings) {
    assert.match(w, /^desktop: /);
    assert.ok(!w.includes(TOKEN), "a warning carries the token");
    assert.ok(!w.includes(SERVICE), "a warning carries a keychain id");
    assert.ok(!w.includes("denied"), "a warning carries an error message");
  }
}

test("wiring (a): a refused keychain delete still opens the window, and the failure is counted", async () => {
  const pc = computer({ refuseDelete: true, network: "ok" });
  const run = pc.launch();
  assert.deepEqual(run.events, ["window"]);
  assert.equal(await run.outcome, "failed");
  assert.equal(parseFailures(pc.disk.get(SETTLE_FAILURES_FILE) ?? null), 1);
  assert.equal(pc.keyring.get(ENDING_ID), "1");
  assert.equal(pc.warnings.length, 1);
  assertValueFree(pc.warnings);
});

test("wiring (b): a hung network does not delay the window; the settle gives up at the bound", async () => {
  const pc = computer({ network: "hung" });
  let runOut: () => void = () => {};
  const asked: number[] = [];
  const run = pc.launch((ms) => {
    asked.push(ms);
    return new Promise((done) => {
      runOut = done;
    });
  });
  // The window is open before the settle has had any answer at all.
  assert.deepEqual(run.events, ["window"]);
  let finished = false;
  void run.outcome.then(() => {
    finished = true;
  });
  await new Promise((done) => setImmediate(done));
  assert.equal(finished, false);
  assert.deepEqual(asked, [SETTLE_TIMEOUT_MS]);
  assert.ok(SETTLE_TIMEOUT_MS <= 10_000);
  runOut();
  assert.equal(await run.outcome, "timeout");
  assert.equal(parseFailures(pc.disk.get(SETTLE_FAILURES_FILE) ?? null), 1);
  assertValueFree(pc.warnings);
});

test("wiring (c): the marker does not loop: the third failure drops it and the next launch has no marker", async () => {
  const pc = computer({ network: "hung" });
  const now = () => Promise.resolve();
  assert.equal(await pc.launch(now).outcome, "timeout");
  assert.equal(await pc.launch(now).outcome, "timeout");
  const third = pc.launch(now);
  assert.deepEqual(third.events, ["window"]);
  assert.equal(await third.outcome, "dropped");
  assert.equal(pc.keyring.has(ENDING_ID), false);
  assert.equal(pc.keyring.has(TOKEN_ID), false);
  const callsBefore = pc.calls.length;
  const fourth = pc.launch(now);
  assert.deepEqual(fourth.events, ["window"]);
  assert.equal(await fourth.outcome, "none");
  assert.equal(pc.calls.length, callsBefore);
  assert.equal(pc.disk.has(SETTLE_FAILURES_FILE), false);
  assert.equal(
    pc.warnings.filter((w) => w.includes(`dropped after ${MAX_SETTLE_FAILURES}`)).length,
    1,
  );
  assertValueFree(pc.warnings);
});

test("wiring (c, refused delete): after the drop a marker the keychain keeps is never settled again", async () => {
  const pc = computer({ refuseDelete: true, network: "ok" });
  assert.equal(await pc.launch().outcome, "failed");
  assert.equal(await pc.launch().outcome, "failed");
  assert.equal(await pc.launch().outcome, "dropped");
  const callsBefore = pc.calls.length;
  const next = pc.launch();
  assert.deepEqual(next.events, ["window"]);
  assert.equal(await next.outcome, "skipped");
  // The page's own settle before a sign-in no longer runs into it either.
  assert.deepEqual(await next.pending.settle(), { outcome: "none" });
  assert.equal(pc.calls.length, callsBefore);
  assert.equal(parseFailures(pc.disk.get(SETTLE_FAILURES_FILE) ?? null), MAX_SETTLE_FAILURES);
  assertValueFree(pc.warnings);
});

test("a successful settle clears the count", async () => {
  const pc = computer({ network: "ok" });
  pc.disk.set(SETTLE_FAILURES_FILE, JSON.stringify({ failed: 2 }));
  assert.equal(await pc.launch().outcome, "settled");
  assert.equal(pc.disk.has(SETTLE_FAILURES_FILE), false);
  assert.equal(pc.keyring.has(ENDING_ID), false);
  assert.equal(pc.keyring.has(TOKEN_ID), false);
  assert.deepEqual(pc.warnings, []);
});

test("a settle that finishes after the bound still clears the count", async () => {
  const disk = memoryFiles();
  const warnings: string[] = [];
  let finish: () => void = () => {};
  const pending = pendingEnd({
    settle: () =>
      new Promise((done) => {
        finish = () => done({ outcome: "ended", cause: "signed_out" });
      }),
    hasMarker: async () => true,
    drop: async () => {},
    files: disk.files,
    wait: () => Promise.resolve(),
    warn: (message) => warnings.push(message),
  });
  assert.equal(await pending.launch(), "timeout");
  assert.equal(parseFailures(disk.map.get(SETTLE_FAILURES_FILE) ?? null), 1);
  finish();
  await new Promise((done) => setImmediate(done));
  assert.equal(disk.map.has(SETTLE_FAILURES_FILE), false);
  assertValueFree(warnings);
});

test("nothing marked: no call, no count, no warning", async () => {
  const pc = computer({ network: "ok" });
  pc.keyring.delete(ENDING_ID);
  assert.equal(await pc.launch().outcome, "none");
  assert.deepEqual(pc.calls, []);
  assert.equal(pc.disk.has(SETTLE_FAILURES_FILE), false);
  assert.deepEqual(pc.warnings, []);
});

test("the launch's settle runs once; the page's settle waits for it", async () => {
  const pc = computer({ network: "ok" });
  const run = pc.launch();
  assert.equal(run.pending.launch(), run.pending.launch());
  assert.deepEqual(await run.pending.settle(), { outcome: "none" });
  assert.equal(await run.outcome, "settled");
  assert.equal(pc.calls.length, 1);
});

test("a new sign-out starts a fresh count", async () => {
  const pc = computer({ network: "ok" });
  pc.disk.set(SETTLE_FAILURES_FILE, JSON.stringify({ failed: MAX_SETTLE_FAILURES }));
  pc.keyring.delete(ENDING_ID);
  const run = pc.launch();
  await run.pending.reset();
  assert.equal(pc.disk.has(SETTLE_FAILURES_FILE), false);
});

test("the count file holds a number only, and anything unreadable counts as none", () => {
  assert.equal(parseFailures(null), 0);
  assert.equal(parseFailures("not json"), 0);
  assert.equal(parseFailures('{"failed":-1}'), 0);
  assert.equal(parseFailures('{"failed":1.5}'), 0);
  assert.equal(parseFailures('{"failed":"2"}'), 0);
  assert.equal(parseFailures('{"failed":2}'), 2);
  assert.equal(parseFailures('{"failed":99}'), MAX_SETTLE_FAILURES);
});

test("a start that rejects still opens the window and reports only the error's kind", async () => {
  const log: string[] = [];
  await guardStart({
    start: () => Promise.reject(new TypeError(`/Users/someone/Library ${TOKEN}`)),
    rescue: async () => {
      log.push("window");
    },
    report: (kind) => log.push(kind),
  });
  assert.deepEqual(log, ["start TypeError", "window"]);
});

test("a rescue that throws is reported and never rejects", async () => {
  const log: string[] = [];
  await guardStart({
    start: () => Promise.reject(new Error("x")),
    rescue: () => Promise.reject(new RangeError("y")),
    report: (kind) => log.push(kind),
  });
  assert.deepEqual(log, ["start Error", "window RangeError"]);
  assert.equal(errorKind("a string"), "unknown");
  const odd = new Error("z");
  odd.name = "has a space /path";
  assert.equal(errorKind(odd), "unknown");
});

test("a start that resolves opens nothing extra", async () => {
  const log: string[] = [];
  await guardStart({
    start: async () => {},
    rescue: async () => {
      log.push("window");
    },
    report: (kind) => log.push(kind),
  });
  assert.deepEqual(log, []);
});
