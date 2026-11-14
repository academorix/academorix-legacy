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
 *   mise exec -- node apps/web/scripts/land-shot.mjs grab <Board> --selector "<css>" [--nth n] <area>/<name>
 *       the same for any element (a bespoke drawing that is not a standard frame)
 *   mise exec -- node apps/web/scripts/land-shot.mjs view <Board> [--scale 0.5] [--slice 1600] [--out dir]
 *       saves the whole board as PNG slices to look at (default: a temp folder, printed)
 *
 * <Board> is a file name in the canvas folder without `.dc.html` (LAND_CANVAS overrides the folder).
 * Run from the repository root. Needs the Playwright browsers the e2e tests use.
 */
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WEB, "../..");
const CANVAS =
  process.env.LAND_CANVAS ??
  "/Users/akouta/Projects/figentra/academorix-landing-design/canvas/project";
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
const opt = (k, d) => {
  const i = rest.indexOf(k);
  return i >= 0 ? rest[i + 1] : d;
};
const positional = rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--"));

/** Frames the site redraws itself, and what to photograph inside each. */
const FRAMES = `
  .ld-browser .ld-screen, .ld-shot .device, .ld-shot > .ld-detail, .ld-detail, .device
`;

const browser = await chromium.launch();
const open = async (scale) => {
  const probe = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await probe.goto(`file://${CANVAS}/${board}.dc.html`);
  const size = await probe.evaluate(() => {
    const b = document.querySelector(".ax").getBoundingClientRect();
    return { w: Math.ceil(b.width), h: Math.ceil(b.height) };
  });
  await probe.close();
  const page = await browser.newPage({
    viewport: { width: size.w, height: Math.min(size.h, 1200) },
    deviceScaleFactor: scale,
  });
  await page.goto(`file://${CANVAS}/${board}.dc.html`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  return { page, size };
};

/** Top-level frames only (a `.device` inside a `.ld-detail` is part of that detail). */
const frames = (page) =>
  page.evaluate((sel) => {
    const all = [...document.querySelectorAll(sel)];
    const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    return top.map((el, i) => {
      el.setAttribute("data-land-shot", String(i));
      const r = el.getBoundingClientRect();
      const fig = el.closest(".ld-shot, figure") ?? el.parentElement;
      const kind = el.classList.contains("ld-screen")
        ? "browser"
        : el.classList.contains("device")
          ? "phone"
          : "detail";
      const labelled = el.closest("[aria-label]");
      return {
        i,
        kind,
        w: Math.round(r.width),
        h: Math.round(r.height),
        y: Math.round(r.top + window.scrollY),
        label: labelled?.getAttribute("aria-label") ?? "",
        url: fig?.querySelector(".ld-url")?.textContent?.trim() ?? "",
        caption: fig?.querySelector(".ld-cap")?.textContent?.trim() ?? "",
        coming: Boolean(fig?.querySelector(".ld-corner")),
        dark: Boolean(el.closest(".dark")),
      };
    });
  }, FRAMES);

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
  const { page } = await open(2);
  const selector = opt("--selector", "");
  let el;
  let meta = { kind: "detail" };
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
  // A phone's status chip corner and a browser's own bar are drawn by the site: hide chips on the board.
  await page.addStyleTag({ content: ".ld-corner{visibility:hidden!important}" });
  const png = await el.screenshot({ type: "png" });
  const out = join(WEB, "public", "shots", `${target}.webp`);
  mkdirSync(dirname(out), { recursive: true });
  const info = await sharp(png).webp({ quality: 82 }).toFile(out);
  console.log(
    JSON.stringify({
      frame: meta.kind,
      src: `/shots/${target}.webp`,
      width: info.width,
      height: info.height,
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
await browser.close();
