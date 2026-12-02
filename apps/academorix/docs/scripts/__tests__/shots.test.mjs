// `pnpm --filter @academorix/docs test`: the screenshot pipeline (docs plan section 8; ACA-2688 the
// console, ACA-2689 the app). The captures themselves run on the Mac lane; these tests prove what
// can be proved without a browser or a simulator:
//   - the real catalogue passes its check against the console router, the app's routes, the demo
//     accounts and the guide manifest, and the check catches each kind of mistake
//   - the runs, the manifest, the clip and crop arithmetic and the console's storage are right
//   - the generated Maestro flow signs in by e-mail, never carries a password, sets the mode and the
//     language, captures each shot and puts the language back
//   - both scripts plan without a browser, and refuse to capture without their secret or on the
//     shared simulator
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { APP_ID, deepLink, flowName, runFlow } from "../../src/functions/app-flows.mjs";
import {
  CONSOLE_STORAGE,
  SHARED_DEV_SIMULATOR,
  capturePlan,
  clipAround,
  clipBand,
  consoleStorage,
  manifestProblems,
  missingCaptures,
  pageMismatch,
  pixelBand,
  pngSize,
  readDemoAccounts,
  readMobileRoutes,
  readShotInputs,
  surfaceApps,
  unknownIds,
  updateManifest,
  validateCatalogue,
} from "../../src/functions/shot-plan.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");
const catalogue = JSON.parse(
  readFileSync(join(app, "src", "constants", "shots.catalogue.json"), "utf8"),
);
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
  assert.ok(Object.values(catalogue).some((s) => s.app === "mobile"));
});

test("a good console shot and a good app shot pass", () => {
  assert.deepEqual(problemsOf({ "console-x": consoleShot, "app-x": appShot }), []);
});

test("an apps store screen is a console shot named store-…, and only a console shot", () => {
  assert.deepEqual(problemsOf({ "store-x": consoleShot }), []);
  assert.match(problemsOf({ "store-x": appShot })[0], /starting with "app-"/);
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

test("the demo accounts and their surfaces come from apps/academorix/docs/src/internal/standards/demo-accounts.md", () => {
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
  const manifest = JSON.parse(
    readFileSync(join(app, "src", "constants", "shots.generated.json"), "utf8"),
  );
  assert.deepEqual(manifestProblems(manifest, catalogue), []);
});

test("a console capture chooses its language and mode before the page loads", () => {
  const pairs = new Map(consoleStorage("ar", "light", "2026-11-29T10:00:00.000Z"));
  assert.equal(pairs.get(CONSOLE_STORAGE.locale), "ar");
  assert.equal(pairs.get(CONSOLE_STORAGE.theme), "light");
  assert.equal(pairs.get(CONSOLE_STORAGE.changedAt), "2026-11-29T10:00:00.000Z");
  // The keys are the console's own (apps/academorix/console/src/components/i18n/i18n.tsx, theme.tsx).
  const i18n = readFileSync(
    join(root, "apps/academorix/console/src/components/i18n/i18n.tsx"),
    "utf8",
  );
  const theme = readFileSync(
    join(root, "apps/academorix/console/src/components/theme/theme.tsx"),
    "utf8",
  );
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

test("an app crop is worked out in the simulator's pixels", () => {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(1206, 16);
  png.writeUInt32BE(2622, 20);
  const size = pngSize(png);
  assert.deepEqual(size, { width: 1206, height: 2622 });
  assert.equal(pngSize(Buffer.from("not a png at all, sorry")), null);
  assert.deepEqual(pixelBand({ y: 100, height: 300 }, size, 402), {
    y: 300,
    height: 900,
    width: 1206,
  });
  assert.deepEqual(pixelBand({ y: 800, height: 200 }, size, 402), {
    y: 2400,
    height: 222,
    width: 1206,
  });
});

test("the app flow signs in by e-mail, sets mode and language, captures and restores", () => {
  const subflows = join(root, "apps/academorix/mobile/__tests__/maestro/subflows");
  const run = {
    lang: "ar",
    mode: "light",
    person: "sara@elite.academy",
    ids: ["app-family-schedule", "app-coach-today"],
  };
  const entries = {
    "app-family-schedule": catalogue["app-family-schedule"],
    "app-coach-today": catalogue["app-coach-today"],
  };
  const flow = runFlow(run, entries, { subflows, labels: { light: "Light", dark: "Dark" } });
  const lines = flow.split("\n");
  assert.ok(lines.includes(`appId: ${APP_ID}`));
  assert.ok(flow.includes(`file: ${JSON.stringify(join(subflows, "sign-in-persona.yaml"))}`));
  assert.ok(flow.includes('EMAIL: "sara@elite.academy"'));
  assert.ok(!/PASSWORD/i.test(flow), "a flow never carries a password");
  assert.ok(flow.includes('- tapOn: "Light"'));
  assert.ok(flow.indexOf('- tapOn: "Light"') < flow.indexOf("set-language.yaml"));
  assert.ok(!lines.includes("- back"), "the flow relaunches instead of a back gesture");
  assert.ok(flow.indexOf("- stopApp") > flow.indexOf('- tapOn: "Light"'));
  assert.ok(flow.includes('LANG: "ar"'));
  assert.ok(flow.includes('- openLink: "academorix://family/schedule"'));
  assert.ok(flow.includes('id: "today.content"'));
  assert.ok(flow.includes('- takeScreenshot: "${OUT}/app-family-schedule"'));
  assert.ok(flow.includes('- takeScreenshot: "${OUT}/app-coach-today"'));
  assert.ok(flow.lastIndexOf('LANG: "en"') > flow.lastIndexOf("takeScreenshot"));
  assert.ok(
    lines
      .filter((l) => l.trim() !== "")
      .at(-1)
      ?.includes("sign-out-persona.yaml"),
  );
  for (const m of flow.matchAll(/file: "([^"]+)"/g))
    assert.ok(existsSync(m[1] ?? ""), `${m[1]} exists`);
  const english = runFlow({ ...run, lang: "en" }, entries, {
    subflows,
    labels: { light: "Light", dark: "Dark" },
  });
  assert.ok(!english.includes("set-language.yaml"));
  assert.equal(deepLink("/athlete/progress"), "academorix://athlete/progress");
  assert.equal(flowName(run), "ar-light-sara.yaml");
});

test("the app flow's mode labels are the catalogue's", () => {
  const en = JSON.parse(
    readFileSync(join(root, "packages/figentra/i18n/assets/lang/en.json"), "utf8"),
  );
  assert.equal(typeof en["theming.mode.light"], "string");
  assert.equal(typeof en["theming.mode.dark"], "string");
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

test("both scripts plan without a browser or a simulator", () => {
  const consolePlan = script("screenshots.mjs", ["--plan"]);
  assert.equal(consolePlan.status, 0, consolePlan.stderr);
  assert.match(consolePlan.stdout, /screenshots: \d+ runs/);
  const appPlan = script("app-shots.mjs", ["--plan"]);
  assert.equal(appPlan.status, 0, appPlan.stderr);
  assert.match(appPlan.stdout, /app-shots: \d+ runs/);
  assert.equal(script("screenshots.mjs", ["--plan", "app-family-schedule"]).status, 1);
});

test("the app script writes its flows without a simulator", () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-app-flows-"));
  const res = script("app-shots.mjs", ["--flows", dir, "app-coach-today"]);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(readdirSync(dir).sort(), [
    "ar-dark-lina.yaml",
    "ar-light-lina.yaml",
    "en-dark-lina.yaml",
    "en-light-lina.yaml",
  ]);
});

test("no capture starts without its secret, and never on the shared simulator", () => {
  const consoleRun = script("screenshots.mjs", []);
  assert.equal(consoleRun.status, 2);
  assert.match(consoleRun.stderr, /PREVIEW_DEMO_PASSWORD/);
  assert.equal(script("app-shots.mjs", []).status, 2);
  const shared = script("app-shots.mjs", ["--device", SHARED_DEV_SIMULATOR]);
  assert.equal(shared.status, 2);
  assert.match(shared.stderr, /shared dev simulator/);
  const noPassword = script("app-shots.mjs", ["--device", "00000000-0000-0000-0000-000000000000"]);
  assert.equal(noPassword.status, 2);
  assert.match(noPassword.stderr, /DEMO_PASSWORD/);
});
