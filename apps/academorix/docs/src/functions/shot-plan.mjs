// The screenshot pipeline's plan (docs plan section 8; ACA-2688 for the console, ACA-2689 for the
// app). The catalogue (lib/shots.catalogue.json) is the only list of shots: these functions check
// it against the code, split it into capture runs and keep the list of captures that exist
// (lib/shots.generated.json). Both capture scripts and their tests use them:
//
//   scripts/screenshots.mjs   the console, Playwright against the local preview and the demo seed
//   scripts/app-shots.mjs     the app, an iOS simulator driven by Maestro flows
//
// The captures run on the Mac lane (box agents have no browser and no simulator); everything here
// reads files only, so the box can check a plan without capturing anything. No network, no secret,
// no personal data: the people are the demo world's fictional cast (apps/academorix/docs/src/internal/standards/demo-accounts.md).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { routeMatches } from "./drift.ts";

/** The languages and colour modes every shot is captured in (apps/academorix/docs/src/internal/standards/docs.md, Screenshots). */
export const SHOT_LANGS = ["en", "ar"];
export const SHOT_MODES = ["light", "dark"];
/** The languages a caption or alt text may be written in. */
const TEXT_LANGS = ["en", "ar", "ru"];

/** Console captures are taken at 2x, so text renders at 11 px or more (design map rule 8). */
export const CONSOLE_SCALE = 2;

/** The simulator another session owns: no capture ever runs on it (apps/academorix/mobile/__tests__/maestro/config.yaml). */
export const SHARED_DEV_SIMULATOR = "BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1";

/**
 * Where the console keeps its language and colour mode in the browser (apps/academorix/console/src/components/i18n/i18n.tsx,
 * apps/academorix/console/src/components/theme/theme.tsx). The console is dark when nothing is chosen, so a light capture
 * must choose light; the "changed at" time stops an older server copy from undoing that choice.
 */
export const CONSOLE_STORAGE = {
  locale: "academorix.console.locale",
  theme: "academorix.console.theme",
  changedAt: "academorix.appearance.changedAt",
};

/** The fields a catalogue entry may have; anything else is a typo. */
const FIELDS = new Set([
  "app",
  "path",
  "as",
  "width",
  "height",
  "caption",
  "alt",
  "focus",
  "wait",
  "crop",
  "regions",
]);

/** Size limits per app: console in CSS pixels, app in points (an iPhone portrait screen). */
const SIZES = {
  console: { width: [320, 1920], height: [200, 3200] },
  mobile: { width: [320, 440], height: [568, 956] },
};

/** Every file under `dir`, relative to it, with `/` between folders. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => `${name}/${f}`) : [name];
  });
}

/**
 * The console's routes: every react-router path (nested ones join their parents) and the paths the
 * UI registry maps route ids and create flows to. The same reading as scripts/docs-check.mjs.
 */
export function readConsoleRoutes(root) {
  const router = readFileSync(join(root, "apps/academorix/console/src/app/router.tsx"), "utf8");
  const registry = readFileSync(
    join(root, "apps/academorix/console/src/components/platform/ui-tools/registry.ts"),
    "utf8",
  );
  return [
    ...[...router.matchAll(/\bpath: "([^"]*)"/g)].map((m) => m[1] ?? ""),
    ...[...registry.matchAll(/: "(\/[a-z0-9/:._-]*)",?$/gm)].map((m) => m[1] ?? ""),
  ];
}

/**
 * The app's routes from its expo-router files (apps/academorix/mobile/src/app): groups `(name)` and `index` drop
 * out, `[id]` is a parameter and `[...rest]` the rest. Layouts and `+` files are not screens.
 */
export function readMobileRoutes(root) {
  const dir = join(root, "apps/academorix/mobile/src/app");
  return files(dir)
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => f.slice(0, -".tsx".length).split("/"))
    .filter((segs) => {
      const last = segs[segs.length - 1] ?? "";
      return last !== "_layout" && !last.startsWith("+");
    })
    .map((segs) =>
      segs
        .filter((s) => !/^\(.*\)$/.test(s) && s !== "index")
        .map((s) => {
          const rest = /^\[\.\.\.(.+)\]$/.exec(s);
          if (rest) return "*";
          const param = /^\[(.+)\]$/.exec(s);
          return param ? `:${param[1]}` : s;
        })
        .join("/"),
    )
    .map((p) => `/${p}`);
}

/**
 * The apps a demo person signs in to, from the surface column: the words outside brackets, so
 * "app (coach + family), console (coach)" is both and "app (the console tells her to use the app)"
 * is the app only.
 */
export function surfaceApps(surface) {
  const bare = surface.replace(/\([^)]*\)/g, " ");
  return ["console", "app"].filter((a) => new RegExp(`\\b${a}\\b`).test(bare));
}

/**
 * The demo world's sign-in accounts (apps/academorix/docs/src/internal/standards/demo-accounts.md, "Sign-in accounts"): email → the surface
 * column ("console", "app", "app (coach + family), console (coach)" …).
 */
export function readDemoAccounts(root) {
  const text = readFileSync(
    join(root, "apps/academorix/docs/src/internal/standards/demo-accounts.md"),
    "utf8",
  );
  const start = text.indexOf("## Sign-in accounts");
  const end = text.indexOf("\n## ", start + 1);
  const section = text.slice(start, end === -1 ? undefined : end);
  const accounts = new Map();
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    const email = /^`([^`\s]+@[^`\s]+)`$/.exec(cells[2] ?? "");
    if (email?.[1]) accounts.set(email[1], cells[5] ?? "");
  }
  return accounts;
}

/** The guide anchors some app places (packages/academorix/domain/src/core/generated/guide-manifest.ts): id → apps. */
export function readAnchors(root) {
  const text = readFileSync(
    join(root, "packages/academorix/domain/src/core/generated/guide-manifest.ts"),
    "utf8",
  );
  const anchors = new Map();
  for (const m of text.matchAll(/^\s+"([^"]+)": \{.*"apps":\[([^\]]*)\]/gm))
    anchors.set(
      m[1],
      [...(m[2] ?? "").matchAll(/"([^"]+)"/g)].map((a) => a[1]),
    );
  return anchors;
}

/** Everything validateCatalogue checks an entry against, read from the repository. */
export function readShotInputs(root) {
  return {
    consoleRoutes: readConsoleRoutes(root),
    mobileRoutes: readMobileRoutes(root),
    accounts: readDemoAccounts(root),
    anchors: readAnchors(root),
  };
}

const isInt = (v) => typeof v === "number" && Number.isInteger(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";

/** The problems of one caption or alt text block, named after `field`. */
function wordsProblems(field, value) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return [`${field} must be an object of texts per language`];
  const out = [];
  if (!isText(value.en)) out.push(`${field}.en is missing (English is written first)`);
  for (const [lang, text] of Object.entries(value)) {
    if (!TEXT_LANGS.includes(lang)) out.push(`${field}.${lang} is not a Help Centre language`);
    else if (!isText(text)) out.push(`${field}.${lang} is empty`);
  }
  return out;
}

/**
 * Every problem of the catalogue, as `<id>: <problem>`. An entry needs: an id that starts with its
 * app (`console-…`, `app-…`; a console shot of the apps store is `store-…`); a path some route serves; a demo account (`as`) whose surface is that
 * app; a size within the app's limits; an English caption and alt text. `focus` (console only) is a
 * guide anchor the console places, and the capture is cropped to it; `wait` (app only) is a testID
 * the flow waits for; `crop` keeps a band of the screen, `{ "y", "height" }` inside the shot;
 * `regions` names where a help figure starts inside the capture (MDX `<Figure shot region>`), each
 * `{ "x", "y", "height" }` in whole units inside the shot.
 */
export function validateCatalogue(catalogue, inputs) {
  const problems = [];
  for (const [id, spec] of Object.entries(catalogue)) {
    const add = (text) => problems.push(`${id}: ${text}`);
    if (typeof spec !== "object" || spec === null) {
      add("is not an object");
      continue;
    }
    for (const key of Object.keys(spec)) if (!FIELDS.has(key)) add(`unknown field "${key}"`);
    const app = spec.app;
    if (app !== "console" && app !== "mobile") {
      add(`app must be "console" or "mobile", not ${JSON.stringify(app)}`);
      continue;
    }
    const prefix = app === "console" ? "console-" : "app-";
    // The apps store's screens (landing apps-store catalogue) are console captures named `store-…`.
    const prefixes = app === "console" ? [prefix, "store-"] : [prefix];
    if (!prefixes.some((p) => new RegExp(`^${p}[a-z0-9]+(?:-[a-z0-9]+)*$`).test(id)))
      add(`the id must be lowercase words joined by "-", starting with "${prefix}"`);

    if (typeof spec.path !== "string" || !spec.path.startsWith("/")) add("path must start with /");
    else {
      const routes = app === "console" ? inputs.consoleRoutes : inputs.mobileRoutes;
      if (!routeMatches(spec.path, routes))
        add(`no ${app === "console" ? "console" : "app"} route serves ${spec.path}`);
    }

    const surface = inputs.accounts.get(spec.as);
    if (surface === undefined)
      add(
        `"${spec.as}" is not a demo account in apps/academorix/docs/src/internal/standards/demo-accounts.md`,
      );
    else if (!surfaceApps(surface).includes(app === "console" ? "console" : "app"))
      add(`"${spec.as}" does not use the ${app === "console" ? "console" : "app"} (${surface})`);

    const limits = SIZES[app];
    for (const dim of ["width", "height"]) {
      const v = spec[dim];
      const [lo, hi] = limits[dim];
      if (!isInt(v) || v < lo || v > hi) add(`${dim} must be a whole number from ${lo} to ${hi}`);
    }

    problems.push(...wordsProblems("caption", spec.caption).map((p) => `${id}: ${p}`));
    problems.push(...wordsProblems("alt", spec.alt).map((p) => `${id}: ${p}`));

    if (spec.focus !== undefined) {
      if (app !== "console") add("focus is for console shots (an app shot uses crop)");
      else if (!(inputs.anchors.get(spec.focus) ?? []).includes("console"))
        add(`focus "${spec.focus}" is not a guide anchor the console places`);
    }
    if (spec.wait !== undefined) {
      if (app !== "mobile") add("wait is for app shots (a console shot waits for its focus)");
      else if (typeof spec.wait !== "string" || !/^[a-zA-Z][\w.-]*$/.test(spec.wait))
        add("wait must be a testID");
    }
    if (spec.crop !== undefined) {
      const c = spec.crop;
      const ok =
        typeof c === "object" &&
        c !== null &&
        Object.keys(c).every((k) => k === "y" || k === "height") &&
        isInt(c.y) &&
        isInt(c.height) &&
        c.y >= 0 &&
        c.height >= 80 &&
        isInt(spec.height) &&
        c.y + c.height <= spec.height;
      if (!ok)
        add('crop must be { "y", "height" } in whole units, at least 80 high, inside the shot');
      if (spec.focus !== undefined) add("use focus or crop, not both");
    }
    if (spec.regions !== undefined) {
      const regions = spec.regions;
      if (typeof regions !== "object" || regions === null || Array.isArray(regions))
        add("regions must be an object of named regions");
      else
        for (const [name, r] of Object.entries(regions)) {
          const ok =
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) &&
            typeof r === "object" &&
            r !== null &&
            Object.keys(r).every((k) => k === "x" || k === "y" || k === "height") &&
            isInt(r.x) &&
            isInt(r.y) &&
            isInt(r.height) &&
            r.x >= 0 &&
            r.y >= 0 &&
            r.height >= 80 &&
            isInt(spec.width) &&
            isInt(spec.height) &&
            r.x < spec.width &&
            r.y + r.height <= spec.height;
          if (!ok)
            add(
              `region "${name}" must be a lowercase name and { "x", "y", "height" } in whole units, at least 80 high, inside the shot`,
            );
        }
    }
  }
  return problems;
}

/**
 * The capture runs for one app, in order: per language, per colour mode, per person (in the order
 * the catalogue first names them), with that person's shot ids. `only` narrows to some ids.
 */
export function capturePlan(catalogue, { app, only = [], langs = SHOT_LANGS, modes = SHOT_MODES }) {
  const ids = Object.keys(catalogue).filter(
    (id) => catalogue[id]?.app === app && (only.length === 0 || only.includes(id)),
  );
  const people = [...new Set(ids.map((id) => catalogue[id].as))];
  const runs = [];
  for (const lang of langs)
    for (const mode of modes)
      for (const person of people)
        runs.push({ lang, mode, person, ids: ids.filter((id) => catalogue[id].as === person) });
  return runs;
}

/** The ids `only` names that are not shots of `app` in the catalogue. */
export function unknownIds(catalogue, app, only) {
  return only.filter((id) => catalogue[id]?.app !== app);
}

/** The manifest key of one capture: `<lang>/<mode>/<id>` (lib/shots.ts reads it). */
export function manifestKey(lang, mode, id) {
  return `${lang}/${mode}/${id}`;
}

/**
 * The manifest after a run: the captures made now added, and every key whose shot left the
 * catalogue dropped (a page can then no longer show a picture nothing describes). Sorted.
 */
export function updateManifest(manifest, captured, catalogue) {
  const next = {};
  for (const key of [...Object.keys(manifest), ...captured]) {
    const id = key.split("/")[2] ?? "";
    if (Object.hasOwn(catalogue, id)) next[key] = true;
  }
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
}

/** Manifest keys that are malformed or name a language, mode or shot the catalogue does not have. */
export function manifestProblems(manifest, catalogue) {
  return Object.entries(manifest)
    .filter(([key, value]) => {
      const [lang, mode, id, extra] = key.split("/");
      return (
        value !== true ||
        extra !== undefined ||
        !TEXT_LANGS.includes(lang ?? "") ||
        !SHOT_MODES.includes(mode ?? "") ||
        !Object.hasOwn(catalogue, id ?? "")
      );
    })
    .map(([key]) => key);
}

/** The captures the catalogue asks for that do not exist yet (the Mac lane's work list). */
export function missingCaptures(catalogue, manifest, app) {
  const out = [];
  for (const id of Object.keys(catalogue).filter((i) => catalogue[i]?.app === app))
    for (const lang of SHOT_LANGS)
      for (const mode of SHOT_MODES)
        if (manifest[manifestKey(lang, mode, id)] !== true) out.push(manifestKey(lang, mode, id));
  return out;
}

/** The browser storage a console capture starts with: its language and colour mode, chosen now. */
export function consoleStorage(lang, mode, nowIso) {
  return [
    [CONSOLE_STORAGE.locale, lang],
    [CONSOLE_STORAGE.theme, mode],
    [CONSOLE_STORAGE.changedAt, nowIso],
  ];
}

/**
 * Whether the page the capture is about to take is in the run's language and mode: `<html lang>`
 * starts with it, `dir` is rtl for Arabic and ltr otherwise, and the `dark` class matches the mode.
 * A capture in the wrong language or mode is never written.
 */
export function pageMismatch(seen, lang, mode) {
  const wrong = [];
  if (!String(seen.lang ?? "").startsWith(lang)) wrong.push(`lang is "${seen.lang}", not ${lang}`);
  const dir = lang === "ar" ? "rtl" : "ltr";
  if ((seen.dir || "ltr") !== dir) wrong.push(`dir is "${seen.dir}", not ${dir}`);
  if (seen.dark !== (mode === "dark")) wrong.push(`the page is not in ${mode} mode`);
  return wrong;
}

/**
 * The region to capture around a focused element: its box with `pad` around it, inside the
 * viewport, in whole CSS pixels. Null when the element has no box (hidden).
 */
export function clipAround(box, viewport, pad = 16) {
  if (!box || box.width <= 0 || box.height <= 0) return null;
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const right = Math.min(viewport.width, Math.ceil(box.x + box.width + pad));
  const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + pad));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/** The region a `crop` keeps: the full width, a band from `y`. */
export function clipBand(crop, width) {
  return { x: 0, y: crop.y, width, height: crop.height };
}

/** Width and height of a PNG, from its header; null when the bytes are not a PNG. */
export function pngSize(bytes) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || signature.some((b, i) => bytes[i] !== b)) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/**
 * A `crop` band in image pixels: the app shot is described in points, the simulator saves at its
 * own scale (3x on a Pro iPhone), worked out from the image's width.
 */
export function pixelBand(crop, image, shotWidth) {
  const scale = image.width / shotWidth;
  const y = Math.round(crop.y * scale);
  return {
    y,
    height: Math.min(Math.round(crop.height * scale), image.height - y),
    width: image.width,
  };
}

/** Where the site serves a capture from: public/shots/<lang>/<mode>/<id>.png under the docs app. */
export function captureFile(app, lang, mode, id) {
  return join(app, "public", "shots", lang, mode, `${id}.png`);
}
