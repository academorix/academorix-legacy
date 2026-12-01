// Academorix file contract:
// Purpose: the build facts are checked, each channel has its identity, and a production build waits for the cutover.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/app-env.function.ts; README "Build facts", "Channels".

import assert from "node:assert/strict";
import { test } from "node:test";

import { appEnvFromProcess, appIdentity, parseAppEnv } from "../app-env.function.ts";

const good = {
  env: "staging",
  apiUrl: "https://api.staging.academorix.com",
  imgHosts: ["https://media.academorix.com"],
  consoleApex: null,
  version: "1.2.3-45",
};

test("good facts pass", () => {
  assert.deepEqual(parseAppEnv(good), { ok: true, value: good });
});

test("bad facts are refused, field by field", () => {
  const cases: [unknown, string][] = [
    [null, "not an object"],
    [{ ...good, env: "prod" }, "env"],
    [{ ...good, apiUrl: "http://api.academorix.com" }, "apiUrl"],
    [{ ...good, apiUrl: "http://localhost:4000" }, "apiUrl"],
    [{ ...good, apiUrl: "not a url" }, "apiUrl"],
    [{ ...good, imgHosts: "https://a" }, "imgHosts"],
    [{ ...good, imgHosts: ["http://media.academorix.com"] }, "imgHosts"],
    [{ ...good, imgHosts: ["https://media.academorix.com/path"] }, "imgHosts"],
    [{ ...good, consoleApex: "Not An Apex" }, "consoleApex"],
    [{ ...good, version: "latest" }, "version"],
  ];
  for (const [raw, error] of cases) assert.deepEqual(parseAppEnv(raw), { ok: false, error }, error);
});

test("a local build may talk to a local API over http", () => {
  const r = parseAppEnv({ ...good, env: "development", apiUrl: "http://localhost:4000/" });
  assert.ok(r.ok);
  assert.equal(r.ok && r.value.apiUrl, "http://localhost:4000");
});

test("staging is the verification app; production is the Tauri app's identity", () => {
  assert.deepEqual(appIdentity("staging"), {
    appId: "app.academorix.desktop.staging",
    scheme: "academorix-staging",
    productName: "Academorix Staging",
  });
  assert.deepEqual(appIdentity("development"), appIdentity("staging"));
  assert.deepEqual(appIdentity("production"), {
    appId: "app.academorix.console",
    scheme: "academorix",
    productName: "Academorix",
  });
});

test("the build's variables make the facts; production waits for the cutover", () => {
  const vars = {
    VITE_APP_ENV: "staging",
    VITE_API_URL: "https://api.staging.academorix.com",
    DESKTOP_IMG_HOSTS: " https://media.academorix.com , ",
    VITE_CONSOLE_APEX: "",
  };
  assert.deepEqual(appEnvFromProcess(vars, "1.2.3-45"), { ok: true, value: good });
  const prod = { ...vars, VITE_APP_ENV: "production", VITE_API_URL: "https://api.academorix.com" };
  const refused = appEnvFromProcess(prod, "1.2.3");
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? "" : refused.error, /cutover/);
  assert.equal(
    appEnvFromProcess({ ...prod, ACADEMORIX_DESKTOP_CUTOVER: "approved" }, "1.2.3").ok,
    true,
  );
  assert.equal(appEnvFromProcess({ VITE_API_URL: "http://localhost:4000" }, "0.0.1").ok, true);
});
