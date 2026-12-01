#!/usr/bin/env node
/*
 * App screenshots for the Help Centre, taken by script from the demo world on an iOS simulator
 * (docs plan section 8, ACA-2689). The console's are scripts/screenshots.mjs.
 *
 *   pnpm --filter @academorix/docs app-shots:plan [id …]                 check the catalogue, list the runs (no simulator)
 *   pnpm --filter @academorix/docs app-shots --flows <dir> [id …]        write the Maestro flows only
 *   DEMO_PASSWORD=… pnpm --filter @academorix/docs app-shots --device <udid> [id …] [--lang en] [--mode dark]
 *
 * The capture runs on the Mac lane (box agents have no simulator). Before it: a dedicated simulator
 * booted (never the shared dev one, apps/academorix/mobile/__tests__/maestro/config.yaml), the app installed on it and
 * pointed at an API that holds the demo seed (a dev client with Metro and `encore run`, or the e2e
 * build on staging), Maestro on the PATH, and the demo password in DEMO_PASSWORD (from Infisical or
 * your shell; it goes to Maestro as MAESTRO_DEMO_PASSWORD in its environment, never on a command
 * line, in a flow or in the log). The script never builds, installs or boots anything.
 *
 * For every app shot of lib/shots.catalogue.json, in en and ar, light and dark, it runs one flow per
 * person (lib/app-flows.mjs): sign in by e-mail, choose the mode in Settings, switch the language,
 * then open each shot's link, wait, and capture. The simulator's own appearance follows the run's
 * mode, so the status bar and the keyboard match. Each capture is cropped to the shot's `crop` band
 * when it has one (sips) and copied to public/shots/<lang>/<mode>/<id>.png; then it rewrites
 * lib/shots.generated.json. A shot that fails is reported and left out; the run then exits 1.
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { flowName, runFlow } from "../src/functions/app-flows.mjs";
import {
  SHARED_DEV_SIMULATOR,
  SHOT_LANGS,
  SHOT_MODES,
  captureFile,
  capturePlan,
  manifestKey,
  manifestProblems,
  missingCaptures,
  pixelBand,
  pngSize,
  readShotInputs,
  unknownIds,
  updateManifest,
  validateCatalogue,
} from "../src/functions/shot-plan.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../../..");
const subflows = join(root, "apps/academorix/mobile/__tests__/maestro/subflows");
const catalogue = JSON.parse(readFileSync(join(app, "src/constants/shots.catalogue.json"), "utf8"));
const manifestPath = join(app, "src/constants/shots.generated.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

const args = process.argv.slice(2);
const VALUE_FLAGS = ["--lang", "--mode", "--device", "--flows"];
const valueOf = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = args.filter((a, i) => !a.startsWith("--") && !VALUE_FLAGS.includes(args[i - 1] ?? ""));
const langs = valueOf("--lang") ? [valueOf("--lang")] : SHOT_LANGS;
const modes = valueOf("--mode") ? [valueOf("--mode")] : SHOT_MODES;

/** The catalogue's words for the mode choice, in English (the mode is chosen before the language). */
function modeLabels() {
  const en = JSON.parse(
    readFileSync(join(root, "packages/figentra/i18n/assets/lang/en.json"), "utf8"),
  );
  return { light: en["theming.mode.light"], dark: en["theming.mode.dark"] };
}

/** Check the catalogue and the arguments; print the problems. True when there are none. */
function checked() {
  const labels = modeLabels();
  const problems = [
    ...validateCatalogue(catalogue, readShotInputs(root)),
    ...manifestProblems(manifest, catalogue).map(
      (k) => `lib/shots.generated.json: "${k}" names no shot`,
    ),
    ...unknownIds(catalogue, "mobile", only).map((id) => `${id}: not an app shot in the catalogue`),
    ...langs
      .filter((l) => !SHOT_LANGS.includes(l))
      .map((l) => `--lang ${l}: one of ${SHOT_LANGS.join(", ")}`),
    ...modes
      .filter((m) => !SHOT_MODES.includes(m))
      .map((m) => `--mode ${m}: one of ${SHOT_MODES.join(", ")}`),
    ...SHOT_MODES.filter((m) => typeof labels[m] !== "string").map(
      (m) => `packages/figentra/i18n/assets/lang/en.json has no theming.mode.${m}`,
    ),
    ...["sign-in-persona.yaml", "set-language.yaml", "sign-out-persona.yaml"]
      .filter((f) => !existsSync(join(subflows, f)))
      .map((f) => `apps/academorix/mobile/__tests__/maestro/subflows/${f} is missing`),
  ];
  for (const p of problems) console.error(`app-shots: ${p}`);
  return problems.length === 0;
}

const runs = capturePlan(catalogue, { app: "mobile", only, langs, modes });

/** Write every run's flow into `dir`; returns the paths in run order. */
function writeFlows(dir) {
  const labels = modeLabels();
  mkdirSync(dir, { recursive: true });
  return runs.map((run) => {
    const path = join(dir, flowName(run));
    writeFileSync(path, runFlow(run, catalogue, { subflows, labels }));
    return path;
  });
}

if (args.includes("--plan")) {
  const ok = checked();
  for (const r of runs)
    console.log(`${r.lang}/${r.mode}  ${r.person}  ${r.ids.join(" ")}  (${flowName(r)})`);
  const missing = missingCaptures(catalogue, manifest, "mobile");
  console.log(
    `app-shots: ${runs.length} runs, ${runs.reduce((n, r) => n + r.ids.length, 0)} captures; ${missing.length} not taken yet`,
  );
  process.exit(ok ? 0 : 1);
}

if (!checked()) process.exit(1);

const flowsDir = valueOf("--flows");
if (args.includes("--flows")) {
  if (!flowsDir) {
    console.error("app-shots: --flows needs a folder");
    process.exit(2);
  }
  for (const path of writeFlows(resolve(flowsDir))) console.log(path);
  process.exit(0);
}

const device = valueOf("--device");
if (!device) {
  console.error("app-shots: --device <udid> is required (a dedicated, booted simulator)");
  process.exit(2);
}
if (device === SHARED_DEV_SIMULATOR) {
  console.error("app-shots: the shared dev simulator is refused; use a dedicated one");
  process.exit(2);
}
const password = process.env.DEMO_PASSWORD;
if (!password) {
  console.error(
    "app-shots: DEMO_PASSWORD is not set (the demo world's password, apps/academorix/docs/src/internal/standards/demo-accounts.md)",
  );
  process.exit(2);
}

/** Run a tool; its output goes to the terminal. True when it exits 0. */
function exec(cmd, cmdArgs, env = process.env) {
  const res = spawnSync(cmd, cmdArgs, { stdio: "inherit", env });
  return res.status === 0;
}

const booted = spawnSync("xcrun", ["simctl", "list", "devices", "booted", "-j"], {
  encoding: "utf8",
});
const bootedIds =
  booted.status === 0
    ? [...booted.stdout.matchAll(/"udid"\s*:\s*"([^"]+)"/g)].map((m) => m[1])
    : [];
if (!bootedIds.includes(device)) {
  console.error(`app-shots: simulator ${device} is not booted (this script never boots one)`);
  process.exit(2);
}
if (
  spawnSync("xcrun", ["simctl", "get_app_container", device, "app.academorix.mobile"]).status !== 0
) {
  console.error("app-shots: the app is not installed on that simulator");
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), "academorix-app-shots-"));
const flows = writeFlows(join(work, "flows"));
const env = { ...process.env, MAESTRO_DEMO_PASSWORD: password };
delete env.DEMO_PASSWORD;
const captured = [];
const failed = [];
try {
  runs.forEach((r, i) => {
    const out = join(work, "out", r.lang, r.mode);
    mkdirSync(out, { recursive: true });
    if (!exec("xcrun", ["simctl", "ui", device, "appearance", r.mode]))
      console.error(
        `app-shots: could not set the simulator to ${r.mode}; the app's own setting still applies`,
      );
    const ok = exec("maestro", ["--device", device, "test", flows[i], "-e", `OUT=${out}`], env);
    for (const id of r.ids) {
      const key = manifestKey(r.lang, r.mode, id);
      const raw = join(out, `${id}.png`);
      if (!existsSync(raw)) {
        failed.push(`${key}: no capture${ok ? "" : " (the flow failed)"}`);
        continue;
      }
      const spec = catalogue[id];
      const file = captureFile(app, r.lang, r.mode, id);
      mkdirSync(dirname(file), { recursive: true });
      if (spec.crop) {
        const size = pngSize(readFileSync(raw));
        if (!size) {
          failed.push(`${key}: the capture is not a PNG`);
          continue;
        }
        const band = pixelBand(spec.crop, size, spec.width);
        const cropped = exec("sips", [
          "-c",
          String(band.height),
          String(band.width),
          "--cropOffset",
          String(band.y),
          "0",
          raw,
          "--out",
          file,
        ]);
        if (!cropped) {
          failed.push(`${key}: sips could not crop it`);
          continue;
        }
      } else copyFileSync(raw, file);
      captured.push(key);
      console.log(key);
    }
  });
} finally {
  writeFileSync(
    manifestPath,
    `${JSON.stringify(updateManifest(manifest, captured, catalogue), null, 2)}\n`,
  );
}
for (const f of failed) console.error(`app-shots: not taken ${f}`);
console.log(
  `app-shots: ${captured.length} taken, ${failed.length} failed (flows and raw captures in ${work})`,
);
process.exitCode = failed.length ? 1 : 0;
