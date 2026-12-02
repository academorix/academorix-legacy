// Academorix file contract:
// Purpose: the console finds the Electron preload only when it has the right shape, and calls it as given.
// Boundary: tests with a stand-in global; restored after each test.
// Runtime: node --test (scripts/run-node-tests.mjs).
// Governing contract: lib/electron-shell.ts; apps/desktop/README.md ("The bridge").

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { electronShell } from "../electron-shell";

afterEach(() => {
  Reflect.deleteProperty(globalThis, "academorixDesktop");
});

test("no preload, or the wrong shape: not the Electron app", () => {
  assert.equal(electronShell(), undefined);
  for (const odd of [null, 1, "x", {}, { invoke: () => 1 }, { invoke: 1, on: () => 1 }]) {
    Reflect.set(globalThis, "academorixDesktop", odd);
    assert.equal(electronShell(), undefined, JSON.stringify(odd));
  }
});

test("invoke and on reach the preload as given; stop listening stops", async () => {
  const seen: unknown[] = [];
  let stopped = 0;
  Reflect.set(globalThis, "academorixDesktop", {
    invoke: async (key: string, input: unknown) => {
      seen.push([key, input]);
      return { ok: true };
    },
    on: (event: string, listener: (payload: unknown) => void) => {
      listener(`${event}!`);
      return () => {
        stopped += 1;
      };
    },
  });
  const shell = electronShell();
  assert.ok(shell);
  assert.deepEqual(await shell.invoke("launcher.set_today", { enabled: false }), { ok: true });
  assert.deepEqual(seen, [["launcher.set_today", { enabled: false }]]);
  const heard: unknown[] = [];
  const off = shell.on("desktop:palette", (p) => heard.push(p));
  assert.deepEqual(heard, ["desktop:palette!"]);
  off();
  assert.equal(stopped, 1);
});
