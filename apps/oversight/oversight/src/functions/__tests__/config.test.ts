import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CONFIG_VARIABLES, DEFAULT_MAP_STYLES, hostOf, parseConfig } from "../config.function.ts";

const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");

describe("the build's configuration", () => {
  it("is the demo with every default when nothing is set", () => {
    const { config, problems } = parseConfig({});
    assert.deepEqual(problems, []);
    assert.equal(config.mode, "demo");
    assert.equal(config.apiBaseUrl, "/api");
    assert.deepEqual(config.mapStyles, DEFAULT_MAP_STYLES);
    assert.equal(config.buildId, "dev");
    assert.equal(config.reporterDsn, null);
  });

  it("reads production, an https API address, the map styles, the build id and the reporter", () => {
    const { config, problems } = parseConfig({
      VITE_OVERSIGHT_MODE: "production",
      VITE_OVERSIGHT_API_URL: "https://api.example.test/oversight",
      VITE_OVERSIGHT_MAP_STYLE_LIGHT: "https://tiles.example.test/light.json",
      VITE_OVERSIGHT_MAP_STYLE_DARK: "https://tiles.example.test/dark.json",
      VITE_OVERSIGHT_BUILD_ID: "3f9a1c2b7d4e",
      VITE_OVERSIGHT_SENTRY_DSN: "https://public@reports.example.test/7",
    });
    assert.deepEqual(problems, []);
    assert.equal(config.mode, "production");
    assert.equal(config.apiBaseUrl, "https://api.example.test/oversight");
    assert.equal(config.mapStyles.dark, "https://tiles.example.test/dark.json");
    assert.equal(config.buildId, "3f9a1c2b7d4e");
    assert.equal(config.reporterDsn, "https://public@reports.example.test/7");
  });

  it("never reads a mode word it does not know as the other mode", () => {
    const { config, problems } = parseConfig({ VITE_OVERSIGHT_MODE: "prod" });
    assert.deepEqual(problems, [{ variable: "VITE_OVERSIGHT_MODE", reason: "unknown_mode" }]);
    assert.equal(config.mode, "demo");
  });

  it("refuses a key in a map style address, and names the variable and never the value", () => {
    for (const style of [
      "https://tiles.example.test/style.json?key=abc",
      "https://tiles.example.test/style.json?access_token=abc",
      "https://user:pass@tiles.example.test/style.json",
    ]) {
      const { config, problems } = parseConfig({ VITE_OVERSIGHT_MAP_STYLE_LIGHT: style });
      assert.deepEqual(problems, [
        { variable: "VITE_OVERSIGHT_MAP_STYLE_LIGHT", reason: "carries_a_key" },
      ]);
      assert.equal(config.mapStyles.light, DEFAULT_MAP_STYLES.light, "the default stands");
      assert.ok(!JSON.stringify(problems).includes("abc"));
    }
  });

  it("allows http only for a local address, and not in production", () => {
    assert.deepEqual(parseConfig({ VITE_OVERSIGHT_API_URL: "http://localhost:4170" }).problems, []);
    assert.deepEqual(
      parseConfig({
        VITE_OVERSIGHT_MODE: "production",
        VITE_OVERSIGHT_API_URL: "http://localhost:4170",
      }).problems,
      [{ variable: "VITE_OVERSIGHT_API_URL", reason: "not_https" }],
    );
    assert.deepEqual(parseConfig({ VITE_OVERSIGHT_API_URL: "http://api.example.test" }).problems, [
      { variable: "VITE_OVERSIGHT_API_URL", reason: "not_https" },
    ]);
    assert.deepEqual(parseConfig({ VITE_OVERSIGHT_API_URL: "ftp://x.test" }).problems, [
      { variable: "VITE_OVERSIGHT_API_URL", reason: "not_https" },
    ]);
  });

  it("takes a path on the page's own host for the API, but not a protocol-relative address", () => {
    assert.deepEqual(parseConfig({ VITE_OVERSIGHT_API_URL: "/api" }).problems, []);
    assert.deepEqual(parseConfig({ VITE_OVERSIGHT_API_URL: "//evil.test/api" }).problems, [
      { variable: "VITE_OVERSIGHT_API_URL", reason: "not_a_url" },
    ]);
    assert.equal(parseConfig({ VITE_OVERSIGHT_API_URL: "not a url" }).config.apiBaseUrl, "/api");
  });

  it("keeps the build id short and plain, because it is printed on pages and sent to support", () => {
    for (const bad of ["a b", "x".repeat(41), "<script>", "id/with/slash"]) {
      const { config, problems } = parseConfig({ VITE_OVERSIGHT_BUILD_ID: bad });
      assert.deepEqual(problems, [{ variable: "VITE_OVERSIGHT_BUILD_ID", reason: "bad_build_id" }]);
      assert.equal(config.buildId, "dev");
    }
  });

  it("takes a public DSN only: https, a public key, a numeric project, never a secret key", () => {
    for (const good of [
      "https://abc123@o42.ingest.de.sentry.io/4508",
      "https://k@errors.example.test/api/3",
    ])
      assert.deepEqual(parseConfig({ VITE_OVERSIGHT_SENTRY_DSN: good }).problems, [], good);
    for (const [bad, reason] of [
      ["not a dsn", "not_a_url"],
      ["http://k@errors.example.test/3", "not_https"],
      ["https://k:topsecret@errors.example.test/3", "carries_a_key"],
      ["https://errors.example.test/3", "not_a_dsn"],
      ["https://k@errors.example.test/project", "not_a_dsn"],
      ["https://k@errors.example.test/3?x=1", "not_a_dsn"],
    ] as const) {
      const { config, problems } = parseConfig({
        VITE_OVERSIGHT_MODE: "production",
        VITE_OVERSIGHT_SENTRY_DSN: bad,
      });
      assert.deepEqual(problems, [{ variable: "VITE_OVERSIGHT_SENTRY_DSN", reason }], bad);
      assert.equal(config.reporterDsn, null, "a wrong DSN reports nothing");
      assert.ok(!JSON.stringify(problems).includes("topsecret"));
    }
    assert.deepEqual(
      parseConfig({ VITE_OVERSIGHT_SENTRY_DSN: "http://k@localhost:8000/1" }).problems,
      [],
      "a local reporter in the demo",
    );
  });

  it("names the host the map's style comes from, for the rules page", () => {
    assert.equal(hostOf(DEFAULT_MAP_STYLES.light), "basemaps.cartocdn.com");
    assert.equal(hostOf("nonsense"), "");
  });
});

describe("the table of variables", () => {
  it("lists nothing as a secret and every name once", () => {
    const names = CONFIG_VARIABLES.map((v) => v.name);
    assert.equal(new Set(names).size, names.length);
    for (const v of CONFIG_VARIABLES) assert.equal(v.secret, false, v.name);
  });

  it("is the README's table: every variable the app and the Worker read is documented there", () => {
    for (const v of CONFIG_VARIABLES)
      assert.ok(readme.includes(`\`${v.name}\``), `README.md does not name ${v.name}`);
  });

  it("covers every VITE_OVERSIGHT_ variable the source reads (except the per-domain switches and the dev flags)", () => {
    const own = new Set(CONFIG_VARIABLES.map((v) => v.name));
    const readByTheApp = new Set<string>();
    for (const file of [
      "../backend.function.ts",
      "../mode.function.ts",
      "../map-config.function.ts",
    ])
      for (const m of readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
        /VITE_OVERSIGHT_[A-Z_]+/g,
      ))
        readByTheApp.add(m[0]);
    const devOnly = new Set([
      "VITE_OVERSIGHT_DATA",
      "VITE_OVERSIGHT_DATA_",
      "VITE_OVERSIGHT_DATA_SESSION",
      "VITE_OVERSIGHT_MOCK",
      "VITE_OVERSIGHT_MOCK_SERVICES",
    ]);
    for (const name of readByTheApp)
      assert.ok(own.has(name) || devOnly.has(name), `${name} is read but not in the table`);
  });
});
