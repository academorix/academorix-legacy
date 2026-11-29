// `pnpm --filter @academorix/docs test`: the screenshot pipeline (docs plan section 8; ACA-2688 the
// console). The captures themselves run on the Mac lane; these tests prove what can be proved
// without a browser:
//   - the real catalogue passes its check against the console router, the app's routes, the demo
//     accounts and the guide manifest, and the check catches each kind of mistake
//   - the runs, the manifest, the clip and crop arithmetic and the console's storage are right
//   - the script plans without a browser, and refuses to capture without its secret
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CONSOLE_STORAGE,
  capturePlan,
  clipAround,
  clipBand,
  consoleStorage,
  manifestProblems,
  missingCaptures,
  pageMismatch,
  readDemoAccounts,
  readMobileRoutes,
  readShotInputs,
  surfaceApps,
  unknownIds,
  updateManifest,
  validateCatalogue,
} from "../lib/shot-plan.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const catalogue = JSON.parse(readFileSync(join(app, "lib", "shots.catalogue.json"), "utf8"));
const inputs = readShotInputs(root);

const consoleShot = {
  app: "console",
  path: "/academy/seasons",
  as: "reem@elite.academy",
  width: 1440,
  height: 900,
  caption: { en: "Seasons in the console." },
  alt: { en: "The console's Seasons page." },
};
const appShot = {
  app: "mobile",
  path: "/family/schedule",
  as: "sara@elite.academy",
  width: 402,
  height: 874,
  caption: { en: "The family schedule." },
  alt: { en: "The app's schedule." },
};
const problemsOf = (entries) => validateCatalogue(entries, inputs);

test("the real catalogue passes its check", () => {
  assert.deepEqual(problemsOf(catalogue), []);
  assert.ok(Object.values(catalogue).some((s) => s.app === "console"));
});

test("a good console shot and a good app shot pass", () => {
  assert.deepEqual(problemsOf({ "console-x": consoleShot, "app-x": appShot }), []);
});

test("each kind of catalogue mistake is found", () => {
  const cases = [
    [{ "console-x": { ...consoleShot, colour: "red" } }, 'unknown field "colour"'],
    [{ console_x: consoleShot }, 'starting with "console-"'],
    [{ "app-x": consoleShot }, 'starting with "console-"'],
    [{ "console-x": { ...consoleShot, app: "web" } }, 'app must be "console" or "mobile"'],
    [{ "console-x": { ...consoleShot, path: "/no/such/place/here" } }, "no console route serves"],
    [{ "app-x": { ...appShot, path: "/no-such-screen" } }, "no app route serves"],
    [{ "console-x": { ...consoleShot, path: "academy/seasons" } }, "path must start with /"],
    [{ "console-x": { ...consoleShot, as: "nobody@example.com" } }, "is not a demo account"],
    [{ "console-x": { ...consoleShot, as: "sara@elite.academy" } }, "does not use the console"],
    [{ "app-x": { ...appShot, as: "karim@elite.academy" } }, "does not use the app"],
    [{ "console-x": { ...consoleShot, width: 4000 } }, "width must be a whole number"],
    [{ "app-x": { ...appShot, height: 874.5 } }, "height must be a whole number"],
    [{ "console-x": { ...consoleShot, caption: { ar: "نص" } } }, "caption.en is missing"],
    [
      { "console-x": { ...consoleShot, alt: { en: "x", de: "y" } } },
      "alt.de is not a Help Centre language",
    ],
    [{ "console-x": { ...consoleShot, focus: "no.suchAnchor" } }, "is not a guide anchor"],
    [{ "app-x": { ...appShot, focus: "invoices.new" } }, "focus is for console shots"],
    [{ "console-x": { ...consoleShot, wait: "today.content" } }, "wait is for app shots"],
    [{ "app-x": { ...appShot, wait: "not a test id" } }, "wait must be a testID"],
    [{ "app-x": { ...appShot, crop: { y: 800, height: 200 } } }, "inside the shot"],
    [{ "app-x": { ...appShot, crop: { y: 0, height: 40 } } }, "at least 80 high"],
    [
      { "console-x": { ...consoleShot, focus: "invoices.new", crop: { y: 0, height: 300 } } },
      "use focus or crop, not both",
    ],
  ];
  for (const [entries, expected] of cases) {
    const found = problemsOf(entries);
    assert.ok(
      found.some((p) => p.includes(expected)),
      `expected "${expected}" in ${JSON.stringify(found)}`,
    );
  }
});

test("a console shot may focus on an anchor the console places", () => {
  assert.deepEqual(
    problemsOf({
      "console-x": { ...consoleShot, path: "/finance/invoices", focus: "invoices.new" },
    }),
    [],
  );
});

test("the app's routes come from its expo-router files", () => {
  const routes = readMobileRoutes(root);
  for (const r of ["/family/schedule", "/coach", "/athlete/progress", "/invoices/:id"])
    assert.ok(routes.includes(r), `${r} in ${routes.length} routes`);
  assert.ok(!routes.some((r) => r.includes("_layout") || r.includes("(")));
});

test("the demo accounts and their surfaces come from docs/DEMO-ACCOUNTS.md", () => {
  const accounts = readDemoAccounts(root);
  assert.match(accounts.get("reem@elite.academy") ?? "", /console/);
  assert.match(accounts.get("sara@elite.academy") ?? "", /app/);
  assert.ok(!accounts.has("Email"));
  assert.deepEqual(surfaceApps(accounts.get("sara@elite.academy") ?? ""), ["app"]);
  assert.deepEqual(surfaceApps(accounts.get("omar@elite.academy") ?? ""), ["console", "app"]);
  assert.deepEqual(surfaceApps("console"), ["console"]);
});

test("the runs go per language, mode and person, in catalogue order", () => {
  const entries = {
    "console-a": consoleShot,
    "console-b": { ...consoleShot, as: "hessa@elite.academy" },
    "console-c": consoleShot,
    "app-a": appShot,
  };
  const runs = capturePlan(entries, { app: "console" });
  assert.equal(runs.length, 2 * 2 * 2);
  assert.deepEqual(runs[0], {
    lang: "en",
    mode: "light",
    person: "reem@elite.academy",
    ids: ["console-a", "console-c"],
  });
  assert.deepEqual(runs[1], {
    lang: "en",
    mode: "light",
    person: "hessa@elite.academy",
    ids: ["console-b"],
  });
  assert.equal(runs[runs.length - 1]?.lang, "ar");
  assert.equal(runs[runs.length - 1]?.mode, "dark");
  const one = capturePlan(entries, {
    app: "console",
    only: ["console-b"],
    langs: ["ar"],
    modes: ["dark"],
  });
  assert.deepEqual(one, [
    { lang: "ar", mode: "dark", person: "hessa@elite.academy", ids: ["console-b"] },
  ]);
  assert.deepEqual(
    capturePlan(entries, { app: "mobile" }).map((r) => r.ids),
    [["app-a"], ["app-a"], ["app-a"], ["app-a"]],
  );
  assert.deepEqual(unknownIds(entries, "console", ["console-a", "app-a", "nope"]), [
    "app-a",
    "nope",
  ]);
});

test("the manifest gains the new captures and loses shots that left the catalogue", () => {
  const entries = { "console-a": consoleShot, "app-a": appShot };
  const next = updateManifest(
    { "en/light/console-gone": true, "en/dark/console-a": true },
    ["ar/light/app-a", "en/light/console-a"],
    entries,
  );
  assert.deepEqual(Object.keys(next), [
    "ar/light/app-a",
    "en/dark/console-a",
    "en/light/console-a",
  ]);
  assert.deepEqual(
    manifestProblems(
      {
        "en/light/console-a": true,
        "en/sepia/console-a": true,
        "en/light/x": true,
        "en/light/console-a/2": true,
      },
      entries,
    ),
    ["en/sepia/console-a", "en/light/x", "en/light/console-a/2"],
  );
  assert.equal(missingCaptures(entries, next, "console").length, 2);
  assert.equal(missingCaptures(entries, {}, "mobile").length, 4);
});

test("the shipped manifest names only catalogue shots", () => {
  const manifest = JSON.parse(readFileSync(join(app, "lib", "shots.generated.json"), "utf8"));
  assert.deepEqual(manifestProblems(manifest, catalogue), []);
});

test("a console capture chooses its language and mode before the page loads", () => {
  const pairs = new Map(consoleStorage("ar", "light", "2026-11-29T10:00:00.000Z"));
  assert.equal(pairs.get(CONSOLE_STORAGE.locale), "ar");
  assert.equal(pairs.get(CONSOLE_STORAGE.theme), "light");
  assert.equal(pairs.get(CONSOLE_STORAGE.changedAt), "2026-11-29T10:00:00.000Z");
  // The keys are the console's own (apps/console/src/lib/i18n.tsx, theme.tsx).
  const i18n = readFileSync(join(root, "apps/console/src/lib/i18n.tsx"), "utf8");
  const theme = readFileSync(join(root, "apps/console/src/lib/theme.tsx"), "utf8");
  assert.ok(i18n.includes(`"${CONSOLE_STORAGE.locale}"`));
  assert.ok(theme.includes(`"${CONSOLE_STORAGE.theme}"`));
  assert.ok(theme.includes(`"${CONSOLE_STORAGE.changedAt}"`));
});

test("a page in the wrong language or mode is caught before the capture", () => {
  assert.deepEqual(pageMismatch({ lang: "ar", dir: "rtl", dark: true }, "ar", "dark"), []);
  assert.deepEqual(pageMismatch({ lang: "en-GB", dir: "", dark: false }, "en", "light"), []);
  assert.equal(pageMismatch({ lang: "en", dir: "ltr", dark: false }, "ar", "light").length, 2);
  assert.equal(pageMismatch({ lang: "en", dir: "ltr", dark: true }, "en", "light").length, 1);
});

test("the clip keeps a margin around the focus and stays inside the shot", () => {
  const viewport = { width: 1440, height: 900 };
  assert.deepEqual(clipAround({ x: 100.4, y: 200.6, width: 300, height: 40 }, viewport), {
    x: 84,
    y: 184,
    width: 333,
    height: 73,
  });
  assert.deepEqual(clipAround({ x: 4, y: 880, width: 1440, height: 60 }, viewport), {
    x: 0,
    y: 864,
    width: 1440,
    height: 36,
  });
  assert.equal(clipAround({ x: 0, y: 1200, width: 100, height: 40 }, viewport), null);
  assert.equal(clipAround(null, viewport), null);
  assert.deepEqual(clipBand({ y: 120, height: 400 }, 1440), {
    x: 0,
    y: 120,
    width: 1440,
    height: 400,
  });
});

/** Run one of the scripts with a clean environment (no password, no console). */
function script(name, args) {
  const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" };
  return spawnSync(process.execPath, [join(app, "scripts", name), ...args], {
    encoding: "utf8",
    env,
    cwd: app,
  });
}

test("the console script plans without a browser", () => {
  const consolePlan = script("screenshots.mjs", ["--plan"]);
  assert.equal(consolePlan.status, 0, consolePlan.stderr);
  assert.match(consolePlan.stdout, /screenshots: \d+ runs/);
  assert.equal(script("screenshots.mjs", ["--plan", "app-family-schedule"]).status, 1);
});

test("no capture starts without its secret", () => {
  const consoleRun = script("screenshots.mjs", []);
  assert.equal(consoleRun.status, 2);
  assert.match(consoleRun.stderr, /PREVIEW_DEMO_PASSWORD/);
});
