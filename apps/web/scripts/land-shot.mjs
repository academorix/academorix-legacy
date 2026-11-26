#!/usr/bin/env node
/**
 * Captures a product shot from a design-canvas board into `public/shots/<area>/<name>.webp`.
 *
 * The 2026-11 design canvas (outside the repo) draws every product shot as live markup inside a
 * frame. On the site a shot is a picture in the same frame (components/land/kit/shot), so this
 * tool photographs the *inside* of a board's frame (the screen, without the browser bar or the
 * phone's hardware, which the site draws itself) at 2x and saves it as WebP.
 *
 *   mise exec -- node apps/web/scripts/land-shot.mjs list <Board>
 *       prints every capturable frame of the board: index, kind, size, its label and caption
 *   mise exec -- node apps/web/scripts/land-shot.mjs grab <Board> <index> <area>/<name>
 *       saves frame <index> to apps/web/public/shots/<area>/<name>.webp and prints the
 *       `{ frame, src, width, height }` to paste into the content document
 *   mise exec -- node apps/web/scripts/land-shot.mjs grab <Board> --selector "<css>" [--nth n] [--frame phone|tablet|browser|stage] <area>/<name>
 *       the same for any element (a bespoke drawing, or a "Shot*" board that is a bare screen:
 *       --selector .ax --frame phone)
 *   … grab … --drop "<css>"
 *       leaves those elements out altogether (display none): the panel closes up around them, for a
 *       deliberately framed part of a panel (recorded in the manifest, as --hide)
 *   … grab … --set "<css>"
 *       re-frames a board window before the grab: "<selector>{prop:value;…}" blocks written as
 *       important inline styles (a window's --fr-k zoom, its canvas offset, its size, a colour);
 *       recorded in the manifest, so land-live.mjs writes the same markup
 *   … grab … --box
 *       records the shot in manifest-box.jsonl (a re-grab on the build box: land-live.mjs build --box)
 *   … grab … --hide "<css>"
 *       also leaves out the elements matching <css> (a comma list), inside the frame or over it;
 *       recorded in the manifest, so land-live.mjs hides them in the live markup too.
 *       A grab always leaves out the lifted cards (.lk-lift) and captions (.fr-cap) the board lays
 *       over or beside the frame (the site draws its own); the ones inside the grabbed element stay.
 *   mise exec -- node apps/web/scripts/land-shot.mjs view <Board> [--scale 0.5] [--slice 1600] [--out dir]
 *       saves the whole board as PNG slices to look at (default: a temp folder, printed)
 *   mise exec -- node apps/web/scripts/land-shot.mjs rebuild <Board> [<Board> …] [--force]
 *   mise exec -- node apps/web/scripts/land-shot.mjs rebuild --missing [--areas modules,tours-run,…]
 *       writes a board this machine does not have from the live shots generated from it, as
 *       scripts/land-shots-src/boards/<Board>.dc.html (see land-board-rebuild.mjs): one `.ax` root
 *       per shot, `#shot-<area>-<name>`, so `grab <Board> --box --selector "#shot-… .lm-fr" …`
 *       re-frames it on the box
 *
 * <Board> is a file name in the canvas folder without `.dc.html` (LAND_CANVAS overrides the folder).
 * A board that is not in that folder but was rebuilt into scripts/land-shots-src/boards is taken
 * from there; the manifest then names the canvas by its repo-relative path, and the board's
 * brand.css / land.css are served from LAND_SITE_CANVAS, else LAND_CANVAS, else the box's site canvas.
 * Run from the repository root. Needs the Playwright browsers the e2e tests use.
 */
import { createRequire } from "node:module";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WEB, "../..");

if (process.argv[2] === "rebuild") {
  const run = spawnSync(
    process.execPath,
    [join(WEB, "scripts", "land-board-rebuild.mjs"), ...process.argv.slice(3)],
    { stdio: "inherit" },
  );
  process.exit(run.status ?? 1);
}

/** Boards rebuilt from their generated shots (land-board-rebuild.mjs), kept in the repository. */
const REBUILT = join(WEB, "scripts", "land-shots-src", "boards");
/** A canvas folder named relative to the repository (as the manifest records the rebuilt boards). */
const canvasPath = (c) => (isAbsolute(c) ? c : resolve(REPO, c));
const SITE_CANVAS = [
  process.env.LAND_SITE_CANVAS,
  process.env.LAND_CANVAS,
  "/work/reference/design/academorix-canvases/academorix-site-canvas/project",
]
  .filter(Boolean)
  .map(canvasPath)
  .find((c) => existsSync(join(c, "land.css")));
let CANVAS = canvasPath(
  process.env.LAND_CANVAS ??
    "/Users/akouta/Projects/figentra/academorix-landing-design/canvas-v21-4/project",
);
const require = createRequire(join(REPO, "tests/e2e/package.json"));
const { chromium } = require("@playwright/test");
// sharp comes with Next (its image optimiser), not as a dependency of this app.
const webRequire = createRequire(join(WEB, "package.json"));
const sharp = createRequire(webRequire.resolve("next/package.json"))("sharp");

const [cmd, boardArg, ...rest] = process.argv.slice(2);
if (!cmd || !boardArg) {
  console.error("usage: land-shot.mjs list|grab|view <Board> …  (see the file header)");
  process.exit(2);
}
const board = boardArg.replace(/\.dc\.html$/, "");
if (
  !existsSync(join(CANVAS, `${board}.dc.html`)) &&
  existsSync(join(REBUILT, `${board}.dc.html`))
) {
  CANVAS = REBUILT;
  console.error(`land-shot: ${board} is a rebuilt board (${relative(REPO, REBUILT)})`);
}
const opt = (k, d) => {
  const i = rest.indexOf(k);
  return i >= 0 ? rest[i + 1] : d;
};
const positional = rest.filter(
  (a, i) => !a.startsWith("--") && (!rest[i - 1]?.startsWith("--") || rest[i - 1] === "--box"),
);

/**
 * Frames the site redraws itself (components/land/kit/frames.tsx), and what to photograph inside
 * each: the page inside a browser or window, the screen inside a phone or tablet, a whole stage
 * (only when it holds no device). Canvas v18 draws them with `fr-*` classes; the earlier `ld-*`
 * ones are still understood.
 */
const DEVICES = [
  [".fr-browser .fr-view, .ld-browser .ld-screen", "browser"],
  [".fr-window .fr-view", "window"],
  [".fr-iphone .fr-screen, .ld-shot .device, .device", "phone"],
  [".fr-android .fr-screen", "android"],
  [".fr-ipad .fr-screen", "tablet"],
];
const STAGES = ".fr-stage, .ld-shot > .ld-detail, .ld-detail";
/** Hardware and chrome the site's own frames draw: left out of the picture. */
const HIDE =
  ".ld-corner,.fr-corner{visibility:hidden!important}" + ".device>.ld-sbar{display:none!important}";
/** A device's own hardware: the site draws it around a device frame, never inside a stage. */
const HIDE_HARDWARE = ".fr-island,.fr-sbar,.fr-homeind,.fr-btns{visibility:hidden!important}";

/**
 * The boards address pictures as `/_blob/<id>` (the canvas's own store). Locally they come from:
 * the photo library (`<canvas>/../assets-landing.json` maps `img-0NN` → blob id) and, for drawn
 * avatars and anything else, a folder of files named `<id>.<ext>` (`LAND_BLOBS`, default
 * `<canvas>/../blobs`). A blob with no local file is reported once, so a capture with a missing
 * picture is never mistaken for a good one.
 */
const BLOB_DIR = process.env.LAND_BLOBS ?? resolve(CANVAS, "..", "blobs");
/** The site's own copies of the pictures (land-live.mjs writes them): the last place looked. */
const SITE_BLOBS = join(WEB, "public", "shots", "_blob");
const blobFile = new Map();
for (const map of [
  join(WEB, "scripts", "land-shots-src", "photo-map.json"),
  resolve(CANVAS, "..", "assets-landing.json"),
])
  try {
    const lib = JSON.parse(readFileSync(map, "utf8"));
    for (const [img, addr] of Object.entries(lib))
      blobFile.set(String(addr).split("/").pop(), join(WEB, "public", "photos", `${img}.webp`));
  } catch {
    // no library map there: only LAND_BLOBS is used
  }
for (const dir of [SITE_BLOBS, BLOB_DIR])
  if (existsSync(dir))
    for (const name of readdirSync(dir))
      blobFile.set(name.replace(/\.[a-z0-9]+$/i, ""), join(dir, name));
const missingBlobs = new Set();
const serveBlobs = async (page) => {
  await page.route(/\/_blob\/[a-f0-9]+/, (route) => {
    const id = route.request().url().split("/").pop();
    const file = blobFile.get(id);
    if (file && existsSync(file)) return route.fulfill({ path: file });
    missingBlobs.add(id);
    return route.abort();
  });
  // a rebuilt board: the canvas stylesheets from the site canvas, photo library copies from the site
  if (CANVAS === REBUILT) {
    for (const sheet of ["brand.css", "land.css"])
      if (SITE_CANVAS)
        await page.route(`file://${REBUILT}/${sheet}`, (route) =>
          route.fulfill({ path: join(SITE_CANVAS, sheet) }),
        );
    await page.route(/^file:\/\/\/photos\//, (route) =>
      route.fulfill({ path: join(WEB, "public", new URL(route.request().url()).pathname) }),
    );
  }
};

const browser = await chromium.launch();
const open = async (scale) => {
  const probe = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await serveBlobs(probe);
  await probe.goto(`file://${CANVAS}/${board}.dc.html`);
  // the board's root; a rebuilt board has one per shot, stacked: the size of them all
  const size = await probe.evaluate(() => {
    const boxes = [...document.querySelectorAll(".ax")].map((e) => e.getBoundingClientRect());
    const top = Math.min(...boxes.map((b) => b.top));
    return {
      w: Math.ceil(Math.max(...boxes.map((b) => b.width))),
      h: Math.ceil(Math.max(...boxes.map((b) => b.bottom)) - top),
    };
  });
  await probe.close();
  const page = await browser.newPage({
    viewport: { width: size.w, height: Math.min(size.h, 1200) },
    deviceScaleFactor: scale,
  });
  await serveBlobs(page);
  await page.goto(`file://${CANVAS}/${board}.dc.html`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  // the board as it settles: entrance animations (a rebuilt board keeps the site's wipes and pops,
  // which start hidden) jump to their end; endless ones (pulses, marching lines) run on
  await page.evaluate(() => {
    for (const a of document.getAnimations())
      if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
  });
  return { page, size };
};

const frames = (page) =>
  page.evaluate(
    ({ devices, stages }) => {
      const found = [];
      for (const [sel, kind] of devices)
        for (const el of document.querySelectorAll(sel)) found.push({ el, kind });
      const deviceEls = found.map((f) => f.el);
      for (const el of document.querySelectorAll(stages))
        if (!deviceEls.some((d) => el.contains(d))) found.push({ el, kind: "stage" });
      // top-level only, in page order
      const top = found
        .filter((f) => !found.some((o) => o.el !== f.el && o.el.contains(f.el)))
        .sort((a, b) =>
          a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        );
      return top.map(({ el, kind }, i) => {
        el.setAttribute("data-land-shot", String(i));
        const r = el.getBoundingClientRect();
        const fig = el.closest(".ld-shot, figure") ?? el.parentElement;
        const labelled = el.closest("[aria-label]");
        return {
          i,
          kind,
          w: Math.round(r.width),
          h: Math.round(r.height),
          y: Math.round(r.top + window.scrollY),
          label: labelled?.getAttribute("aria-label") ?? "",
          url:
            fig?.querySelector(".fr-url, .ld-url")?.textContent?.trim() ??
            fig?.querySelector(".fr-window-bar")?.textContent?.trim() ??
            "",
          caption: fig?.querySelector(".fr-cap, .ld-cap")?.textContent?.trim() ?? "",
          coming: Boolean(fig?.querySelector(".ld-corner, .fr-corner")),
          dark: Boolean(el.closest(".dark")),
        };
      });
    },
    { devices: DEVICES, stages: STAGES },
  );

if (cmd === "list") {
  const { page } = await open(1);
  for (const f of await frames(page))
    console.log(
      `#${f.i} ${f.kind} ${f.w}x${f.h} y=${f.y}${f.dark ? " dark" : ""}${f.coming ? " [status chip]" : ""}` +
        `${f.url ? ` url=${f.url}` : ""}\n     label: ${f.label || "-"}\n     caption: ${f.caption || "-"}`,
    );
} else if (cmd === "grab") {
  const target = positional.at(-1);
  if (!target || !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(target)) {
    console.error("grab needs <area>/<name> in kebab-case, e.g. home/owner-overview");
    process.exit(2);
  }
  const { page } = await open(3);
  const selector = opt("--selector", "");
  let el;
  // --frame names the frame of a --selector grab (a "Shot*" board is a bare screen: --selector .ax).
  let meta = { kind: opt("--frame", "stage") };
  if (selector) el = page.locator(selector).nth(Number(opt("--nth", "0")));
  else {
    const list = await frames(page);
    meta = list[Number(positional[0])];
    if (!meta) {
      console.error(`no frame #${positional[0]} on ${board} (it has ${list.length})`);
      process.exit(1);
    }
    el = page.locator(`[data-land-shot="${meta.i}"]`);
  }
  const hide = opt("--hide", "");
  const drop = opt("--drop", "");
  const set = opt("--set", "");
  // --set: re-frame a board window ("<selector>{prop:value;…}": zoom, offset, size, a colour),
  // as important inline styles, as land-live.mjs writes them into the live markup
  if (set)
    await page.evaluate((text) => {
      for (const [, sel, body] of text.matchAll(/([^{}]+)\{([^}]*)\}/g))
        for (const e of document.querySelectorAll(sel.trim()))
          for (const decl of body.split(";")) {
            const i = decl.indexOf(":");
            if (i >= 0)
              e.style.setProperty(decl.slice(0, i).trim(), decl.slice(i + 1).trim(), "important");
          }
    }, set);
  await page.addStyleTag({ content: meta.kind === "stage" ? HIDE : HIDE + HIDE_HARDWARE });
  // --drop: parts left out of a deliberately framed panel, which closes up around them
  if (drop) await page.addStyleTag({ content: `${drop}{display:none!important}` });
  // Lifted cards and captions that overlap the frame without being part of it, and --hide.
  const hidden = await el.evaluate((target, extra) => {
    let n = 0;
    const off = (e) => {
      e.style.setProperty("visibility", "hidden", "important");
      n++;
    };
    for (const e of document.querySelectorAll(".lk-lift, .fr-cap"))
      if (!target.contains(e) && !e.contains(target)) off(e);
    if (extra) for (const e of document.querySelectorAll(extra)) off(e);
    return n;
  }, hide || null);
  if (hidden)
    console.error(`land-shot: ${hidden} lifted card(s), caption(s) or --hide element(s) left out`);
  // An element inside a board's window (a panel the board crops on purpose) is photographed whole:
  // its ancestors stop clipping, and everything around it is hidden so nothing overlaps it.
  if (selector)
    await el.evaluate((frame) => {
      for (let a = frame.parentElement; a; a = a.parentElement) {
        a.style.setProperty("overflow", "visible", "important");
        a.style.setProperty("clip-path", "none", "important");
      }
      document.body.style.setProperty("visibility", "hidden", "important");
      frame.style.setProperty("visibility", "visible", "important");
    });
  // The board's entrance motion (a phone that wipes in, a toast that pops) finishes before the
  // picture is taken; looping motion is not waited for, and nothing waits more than 8 seconds.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
          .map((a) => a.finished.catch(() => {})),
      ),
      new Promise((done) => setTimeout(done, 8000)),
    ]),
  );
  const png = await el.screenshot({ type: "png" });
  const out = join(WEB, "public", "shots", `${target}.webp`);
  mkdirSync(dirname(out), { recursive: true });
  // Record where the frame came from, so the frame can later be rendered as live
  // HTML (owner rule of 15 Nov: frames are components, not pictures) without capturing again.
  {
    mkdirSync(join(WEB, "scripts", "land-shots-src"), { recursive: true });
    appendFileSync(
      join(
        WEB,
        "scripts",
        "land-shots-src",
        rest.includes("--box") ? "manifest-box.jsonl" : "manifest.jsonl",
      ),
      JSON.stringify({
        target,
        board,
        // a canvas inside the repository (a rebuilt board) is named relative to it
        canvas: CANVAS.startsWith(`${REPO}/`) ? relative(REPO, CANVAS) : CANVAS,
        index: positional[0] ?? null,
        selector,
        nth: opt("--nth", "0"),
        kind: meta.kind,
        ...(hide ? { hide } : {}),
        ...(drop ? { drop } : {}),
        ...(set ? { set } : {}),
      }) + "\n",
    );
  }
  const info = await sharp(png)
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(out);
  console.log(
    JSON.stringify({
      frame: meta.kind,
      src: `/shots/${target}.webp`,
      width: info.width,
      height: info.height,
      ...(meta.dark ? { theme: "dark" } : {}),
      ...(meta.url ? { url: meta.url } : {}),
      ...(meta.label ? { alt: meta.label } : {}),
      ...(meta.caption ? { caption: meta.caption } : {}),
    }),
  );
} else if (cmd === "view") {
  const scale = Number(opt("--scale", "0.5"));
  const slice = Number(opt("--slice", "1600"));
  const out = opt("--out", mkdtempSync(join(tmpdir(), "land-board-")));
  mkdirSync(out, { recursive: true });
  const { page, size } = await open(scale);
  for (let y = 0, i = 0; y < size.h; y += slice, i++) {
    const p = join(out, `${board}-${i}.png`);
    await page.screenshot({
      path: p,
      clip: { x: 0, y, width: size.w, height: Math.min(slice, size.h - y) },
      fullPage: true,
    });
    console.log(p);
  }
} else {
  console.error(`unknown command ${cmd}`);
  process.exit(2);
}
if (missingBlobs.size)
  console.error(
    `land-shot: ${missingBlobs.size} picture(s) of this board have no local file (${[...missingBlobs].join(", ")}); put them in ${BLOB_DIR} as <id>.<ext>`,
  );
await browser.close();
