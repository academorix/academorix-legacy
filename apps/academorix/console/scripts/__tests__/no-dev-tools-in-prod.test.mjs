/**
 * R1-07: which builds carry Dev tools, what a production catalogue drops, and the post-build gate
 * that fails a production `dist` holding any Dev tools marker (planted failures included).
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  DEV_TOOLS_KEY_PREFIX,
  DEV_TOOLS_MARKERS,
  devToolsBuild,
  devToolsLeaks,
  withoutDevTools,
} from "../../src/build/dev-tools.plugin.ts";
import { checkDist } from "../no-dev-tools-in-prod.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

/** A throwaway `dist` holding `files` ({ relative path: text }). */
function dist(files) {
  const dir = mkdtempSync(join(tmpdir(), "console-dist-"));
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}

test("development, staging and preview builds carry Dev tools; production never does", () => {
  for (const env of [undefined, "", "development", "staging", "stage", "preview", "Staging "])
    assert.equal(devToolsBuild(env), true, String(env));
  for (const env of ["production", "prod", " Production "])
    assert.equal(devToolsBuild(env), false, env);
});

test("a production catalogue drops the drawer's strings, a test build keeps them", () => {
  const catalog = {
    "console.dev.title": "Dev tools",
    "console.dev.hint": "Test environments only. Pick a seed account.",
    "console.devices.title": "Devices",
    "console.signIn.title": "Sign in",
  };
  assert.deepEqual(withoutDevTools(catalog, false), {
    "console.devices.title": "Devices",
    "console.signIn.title": "Sign in",
  });
  assert.equal(withoutDevTools(catalog, true), catalog);
});

test("vite.config.ts defines __DEV_TOOLS__ from the app env and prunes the catalogues with it", () => {
  const config = read("../../vite.config.ts");
  assert.match(config, /__DEV_TOOLS__:\s*JSON\.stringify\(devTools\)/);
  assert.match(config, /const devTools = devToolsBuild\(/);
  // Both catalogue paths (the transformed en / ar / ru modules and the indexed ar / ru layout).
  assert.equal(config.match(/withoutDevTools\(/g)?.length, 2);
});

test("the production build runs the gate", () => {
  const pkg = JSON.parse(read("../../package.json"));
  assert.match(pkg.scripts.build, /vite build && .*node scripts\/no-dev-tools-in-prod\.mjs/);
  assert.match(pkg.scripts["build:prod"], /VITE_APP_ENV=production/);
});

test("every catalogue key of the drawer is caught by a marker", () => {
  const en = JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/en.json"));
  const keys = Object.keys(en).filter((k) => k.startsWith(DEV_TOOLS_KEY_PREFIX));
  assert.ok(keys.length >= 5, "the drawer's strings live under console.dev.");
  assert.ok(DEV_TOOLS_MARKERS.includes(DEV_TOOLS_KEY_PREFIX));
  // The subtitle markers are the catalogue's own words.
  const ar = JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/ar.json"));
  const ru = JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/ru.json"));
  for (const hint of [en, ar, ru].map((c) => c["console.dev.hint"]))
    assert.ok(
      DEV_TOOLS_MARKERS.some((m) => hint.startsWith(m)),
      `no marker for the subtitle "${hint}"`,
    );
});

test("a clean production dist passes, source maps of shipped modules included", () => {
  const dir = dist({
    "index.html": "<!doctype html><title>Academorix</title>",
    "assets/index-abc.js": 'const t={"console.signIn.title":"Sign in"};export{t};',
    // The sign-in page's original text keeps its folded-away door; that ships no drawer code.
    "assets/index-abc.js.map": JSON.stringify({
      version: 3,
      sources: ["../../src/routes/sign-in.tsx"],
      sourcesContent: [
        'const DevTools = __DEV_TOOLS__ ? lazy(() => import("@/components/dev/dev-tools-drawer")) : null;',
      ],
      mappings: "",
    }),
  });
  try {
    const lines = [];
    assert.equal(
      checkDist(dir, "production", (l) => lines.push(l)),
      0,
    );
    assert.deepEqual(lines, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("planted: each kind of leak fails a production dist", () => {
  const planted = {
    "a drawer chunk": { "assets/dev-tools-drawer-x1.js": "export default 1;" },
    "a test id": { "assets/index.js": 'e("button",{"data-testid":"dev-tools-button"})' },
    "a catalogue key": {
      "assets/catalog-en.js": 'export default {"console.dev.title":"Dev tools"}',
    },
    "the English subtitle": { "assets/x.js": '"Test environments only. Pick a seed account."' },
    "the Arabic subtitle, escaped": {
      "assets/ar.js":
        '"\\u0644\\u0628\\u064a\\u0626\\u0627\\u062a \\u0627\\u0644\\u0627\\u062e\\u062a\\u0628\\u0627\\u0631 \\u0641\\u0642\\u0637"',
    },
    "the Russian subtitle": {
      "assets/ru.js": '"Только для тестовых сред. Выберите тестовый аккаунт."',
    },
    "a source map of the drawer": {
      "assets/x.js.map": JSON.stringify({
        version: 3,
        sources: ["../../src/components/dev/dev-tools-drawer.tsx"],
        mappings: "",
      }),
    },
    "an unreadable source map": { "assets/y.js.map": "{not json" },
  };
  for (const [what, files] of Object.entries(planted)) {
    const dir = dist(files);
    try {
      const lines = [];
      assert.equal(
        checkDist(dir, "production", (l) => lines.push(l)),
        1,
        what,
      );
      assert.ok(
        lines.some((l) => l.includes("✗")),
        what,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("a staging or preview dist is not scanned: it carries Dev tools on purpose", () => {
  const dir = dist({ "assets/dev-tools-drawer-x1.js": '"console.dev.title"' });
  try {
    assert.equal(
      checkDist(dir, "staging", () => undefined),
      0,
    );
    assert.equal(
      checkDist(dir, undefined, () => undefined),
      0,
    );
    assert.equal(
      checkDist(dir, "production", () => undefined),
      1,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing production dist is an error, not a pass", () => {
  assert.equal(
    checkDist(join(tmpdir(), "no-such-console-dist-r107"), "production", () => undefined),
    2,
  );
});

test("devToolsLeaks names the file and the marker", () => {
  assert.deepEqual(
    devToolsLeaks([
      { path: "a.js", text: "nothing here" },
      { path: "b.js", text: 'x("dev-accounts")' },
    ]),
    [{ path: "b.js", marker: "dev-accounts" }],
  );
});
