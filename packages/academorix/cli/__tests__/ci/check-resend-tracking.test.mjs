#!/usr/bin/env node
/* ACA-2990 F19: Resend open and click tracking stay off on mail.academorix.com and academorix.com
 * (check-resend-tracking.mjs). node:test over planted domain lists and a fake fetch: nothing here calls Resend,
 * and no key is read from the repository. The last test pins the repository side: no sender in this tree turns
 * tracking on. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  SENDING_DOMAINS,
  describe,
  fetchDomains,
  main,
  trackingViolations,
} from "../../src/core/scripts/check/check-resend-tracking.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..", "..", "..");

const off = (name) => ({ id: `id-${name}`, name, open_tracking: false, click_tracking: false });

test("the two sending domains are the ones the CTO read on 1 Dec", () => {
  assert.deepEqual(SENDING_DOMAINS, ["mail.academorix.com", "academorix.com"]);
});

test("both off on both domains is clean", () => {
  assert.deepEqual(trackingViolations(SENDING_DOMAINS.map(off)), []);
  // A domain we do not send from is not judged.
  assert.deepEqual(
    trackingViolations([...SENDING_DOMAINS.map(off), { name: "other.test", click_tracking: true }]),
    [],
  );
});

test("an ON setting, a missing domain and an unreported field are each a violation", () => {
  const v = trackingViolations([
    { ...off("mail.academorix.com"), click_tracking: true },
    { name: "academorix.com", open_tracking: false },
  ]);
  assert.deepEqual(v, [
    { domain: "mail.academorix.com", setting: "click_tracking", problem: "on" },
    { domain: "academorix.com", setting: "click_tracking", problem: "unknown" },
  ]);
  assert.deepEqual(trackingViolations([off("academorix.com")]), [
    { domain: "mail.academorix.com", setting: null, problem: "missing" },
  ]);
  // `null`, a string and a number are not "off".
  for (const value of [null, "false", 0, undefined])
    assert.equal(
      trackingViolations([
        off("academorix.com"),
        { ...off("mail.academorix.com"), open_tracking: value },
      ]).length,
      1,
    );
  assert.match(describe(v).join("\n"), /click_tracking is ON/);
  assert.match(describe(v).join("\n"), /not reported/);
});

test("domain names compare without case", () => {
  assert.deepEqual(trackingViolations(SENDING_DOMAINS.map((n) => off(n.toUpperCase()))), []);
});

/** A fake fetch: a list, then each domain's own record; records GET calls. */
function fakeFetch(records, status = 200) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push([init?.method, url, Boolean(init?.headers?.authorization)]);
    if (status !== 200) return { ok: false, status, json: async () => ({}) };
    if (url.endsWith("/domains"))
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: records.map((r) => ({ id: r.id, name: r.name })) }),
      };
    const id = decodeURIComponent(url.split("/domains/")[1]);
    return { ok: true, status: 200, json: async () => records.find((r) => r.id === id) };
  };
  return { fn, calls };
}

test("fetchDomains sends GET requests only, with the bearer key, and reads each wanted domain", async () => {
  const { fn, calls } = fakeFetch([...SENDING_DOMAINS.map(off), off("other.test")]);
  const got = await fetchDomains("re_test", SENDING_DOMAINS, fn);
  assert.deepEqual(
    got.map((d) => d.name),
    SENDING_DOMAINS,
  );
  assert.ok(calls.length === 3 && calls.every(([m, , auth]) => m === "GET" && auth));
});

test("main: 0 clean, 1 violation, 2 cannot prove", async () => {
  const quiet = (fn) => {
    const log = console.log;
    const err = console.error;
    console.log = console.error = () => {};
    return fn().finally(() => {
      console.log = log;
      console.error = err;
    });
  };
  const dir = mkdtempSync(join(tmpdir(), "resend-tracking-"));
  const clean = join(dir, "clean.json");
  const dirty = join(dir, "dirty.json");
  writeFileSync(clean, JSON.stringify({ data: SENDING_DOMAINS.map(off) }));
  writeFileSync(
    dirty,
    JSON.stringify(SENDING_DOMAINS.map((n) => ({ ...off(n), open_tracking: true }))),
  );
  assert.equal(await quiet(() => main(["--domains-file", clean], {})), 0);
  assert.equal(await quiet(() => main(["--domains-file", dirty], {})), 1);
  // No key and no file: it cannot prove anything.
  assert.equal(await quiet(() => main([], {})), 2);
  // A key that Resend refuses (a sending-only key): cannot prove, never a pass.
  assert.equal(
    await quiet(() => main([], { RESEND_API_KEY: "re_test" }, fakeFetch([], 401).fn)),
    2,
  );
  // A live read that finds tracking on fails.
  const bad = SENDING_DOMAINS.map((n) => ({ ...off(n), click_tracking: true }));
  assert.equal(await quiet(() => main([], { RESEND_API_KEY: "re_test" }, fakeFetch(bad).fn)), 1);
  assert.equal(
    await quiet(() =>
      main([], { RESEND_API_KEY: "re_test" }, fakeFetch(SENDING_DOMAINS.map(off)).fn),
    ),
    0,
  );
});

test("no sender in this tree turns Resend tracking on (the repository side of F19)", () => {
  for (const file of [
    "services/platform/notifications/src/modules/providers/functions/resend.function.ts",
    "apps/academorix/landing/src/functions/forms/deliver.function.ts",
  ]) {
    const src = readFileSync(join(root, file), "utf8");
    assert.match(src, /api\.resend\.com/, `${file} still sends through Resend`);
    // No tracking switch of any spelling, and none set to true.
    assert.equal(
      /(open|click)[_-]?tracking|track[_-]?(opens|clicks)|trackOpens|trackClicks/i.test(src),
      false,
      `${file} must not set Resend tracking (the domain setting stays off)`,
    );
  }
});
