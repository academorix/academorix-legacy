// Academorix file contract:
// Purpose: the academy's Ops switches as main reads them: only an exact `true` flag turns a device on; the reader fails
//          closed (no session, an error, a timeout, any status but 200) and keeps an answer only briefly and only for
//          the same session; the member config read sends the token only as the bearer to the API origin. The four
//          flag keys exist in the flag catalogue.
// Boundary: fakes; reads packages/academorix/api/src/core/flags.ts as text for the catalogue check; no network.
// Runtime: node --test.
// Governing contract: ACA-2792 (Ops switch per academy per device, off by default).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PERIPHERAL_SWITCHES, SWITCHES_TTL_MS } from "../../constants/peripherals.constant.ts";
import { academySwitchReader } from "../academy-switch-reader.function.ts";
import { academySwitchesOf } from "../academy-switches-of.function.ts";
import { fetchMemberConfig, type GetLike } from "../fetch-member-config.function.ts";

const ALL_OFF = {
  barcodeScanner: false,
  receiptPrinter: false,
  cashDrawer: false,
  labelPrinter: false,
};

test("only an exact true flag turns a device on; anything else is off", () => {
  assert.deepEqual(
    academySwitchesOf({
      flags: {
        status: "ok",
        values: {
          "peripherals.receiptPrinter": true,
          "peripherals.cashDrawer": "true",
          "peripherals.labelPrinter": 1,
          "peripherals.barcodeScanner": true,
          "peripherals.cardTerminal": true,
        },
      },
    }),
    { ...ALL_OFF, receiptPrinter: true, barcodeScanner: true },
  );
  for (const body of [
    null,
    "x",
    {},
    { flags: null },
    { flags: { values: [] } },
    { flags: { values: "x" } },
  ])
    assert.deepEqual(academySwitchesOf(body), ALL_OFF, JSON.stringify(body));
});

function reader(answers: (() => Promise<{ status: number; json(): Promise<unknown> }>)[]) {
  const state: { token: string | null; now: number; asked: string[] } = {
    token: "fake-token-1",
    now: 0,
    asked: [],
  };
  const r = academySwitchReader({
    readToken: async () => state.token,
    fetchConfig: async (token) => {
      state.asked.push(token);
      const next = answers.shift();
      if (!next) throw new Error("no more answers");
      return next();
    },
    now: () => state.now,
  });
  return { r, state };
}
const answer = (status: number, body: unknown) => async () => ({ status, json: async () => body });
const ON_BODY = { flags: { values: { "peripherals.receiptPrinter": true } } };

test("the reader keeps an answer briefly for the same session, then asks again", async () => {
  const { r, state } = reader([answer(200, ON_BODY), answer(200, { flags: { values: {} } })]);
  assert.equal((await r.read()).receiptPrinter, true);
  state.now = SWITCHES_TTL_MS - 1;
  assert.equal((await r.read()).receiptPrinter, true);
  assert.equal(state.asked.length, 1);
  state.now = SWITCHES_TTL_MS;
  assert.equal((await r.read()).receiptPrinter, false);
  assert.equal(state.asked.length, 2);
});

test("the reader fails closed: no session, an error, a timeout, a non-200 answer", async () => {
  const signedOut = reader([]);
  signedOut.state.token = null;
  assert.deepEqual(await signedOut.r.read(), {});
  assert.deepEqual(signedOut.state.asked, []);
  for (const bad of [
    answer(401, ON_BODY),
    answer(500, ON_BODY),
    answer(304, ON_BODY),
    async () => {
      throw new Error("offline");
    },
    async () => ({
      status: 200,
      json: async () => {
        throw new Error("not json");
      },
    }),
  ]) {
    const { r } = reader([bad]);
    assert.deepEqual(await r.read(), {});
  }
});

test("a new session or a sign-out never reuses what an earlier session was told", async () => {
  const { r, state } = reader([answer(200, ON_BODY), answer(200, { flags: { values: {} } })]);
  assert.equal((await r.read()).receiptPrinter, true);
  state.token = null;
  assert.deepEqual(await r.read(), {});
  state.token = "fake-token-2";
  assert.equal((await r.read()).receiptPrinter, false);
  assert.deepEqual(state.asked, ["fake-token-1", "fake-token-2"]);
});

test("forget makes the next read ask the server", async () => {
  const { r, state } = reader([answer(200, ON_BODY), answer(200, ON_BODY)]);
  await r.read();
  r.forget();
  await r.read();
  assert.equal(state.asked.length, 2);
});

test("the member config read is a GET to the API origin with the token as the bearer only", async () => {
  const calls: { url: string; init: Parameters<GetLike>[1] }[] = [];
  const fetchFn: GetLike = async (url, init) => {
    calls.push({ url, init });
    return { status: 200, json: async () => ({}) };
  };
  await fetchMemberConfig(fetchFn, "https://api.example.test/", "fake-token-3");
  assert.equal(calls[0]?.url, "https://api.example.test/me/config");
  assert.equal(calls[0]?.init.method, "GET");
  assert.deepEqual(calls[0]?.init.headers, {
    Authorization: "Bearer fake-token-3",
    Accept: "application/json",
  });
  assert.ok(calls[0]?.init.signal instanceof AbortSignal);
  assert.ok(!calls[0]?.url.includes("fake-token-3"));
});

test("every desktop switch is a flag of the catalogue, off everywhere and tenant-overridable", () => {
  const flags = readFileSync(
    new URL("../../../../../../packages/academorix/api/src/core/flags.ts", import.meta.url),
    "utf8",
  );
  for (const { flag } of PERIPHERAL_SWITCHES) {
    const at = flags.indexOf(`"${flag}": offEverywhere(`);
    assert.ok(at > 0, `${flag} is an offEverywhere flag in flags.ts`);
    assert.match(flags.slice(at, at + 200), /,\s*true,?\s*\)/, `${flag} is tenant-overridable`);
  }
});
