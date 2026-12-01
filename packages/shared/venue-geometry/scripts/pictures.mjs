#!/usr/bin/env node
// The picture test (T3, VENUE-3D-REQUIREMENTS 9.2): six fixed views of every sample venue, rendered by the real
// engine in a real browser, compared with the approved pictures, with a side-by-side report.
//
//   pnpm --filter @academorix/venue-geometry pictures            reporting mode: always exits 0, writes the report
//   pnpm --filter @academorix/venue-geometry pictures --blocking fail when a picture moved or is missing (once stable)
//   pnpm --filter @academorix/venue-geometry pictures:approve    take the new pictures as approved (after a person looked)
//   --only=downtown,marina   --views=noon,night          a subset
//
// Output: assets/picture/out/<venue>-<view>.png (new), -diff.png, report.html and summary.json (not committed).
// Approved pictures: assets/picture/approved/<venue>-<view>.webp (committed; lossless WebP keeps the repo small).
// A picture "moved" when more than 1% of its pixels differ by more than 24 in any channel.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import sharp from "sharp";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, "..");
const root = join(pkg, "picture");
const outDir = join(root, "out");
const approvedDir = join(root, "approved");
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const list = (n) =>
  args
    .find((a) => a.startsWith(`--${n}=`))
    ?.split("=")[1]
    ?.split(",");

const VENUES = list("only") ?? [
  "downtown",
  "marina",
  "al-ain-football",
  "al-ain-north-a",
  "al-ain-north-b",
  "al-ain-north-c",
  "dojo",
  "campus",
];
const VIEWS = list("views") ?? ["noon", "evening", "dusk", "night", "above", "levels", "pool"];
// Views that look at one thing only run for the sample venues that have it (keep in step with assets/picture/views.ts `only`).
const ONLY = { pool: ["downtown", "marina"] };
const SIZE = { width: 960, height: 600 };
const CHANNEL = 24;
const MOVED = 0.01;

mkdirSync(outDir, { recursive: true });
mkdirSync(approvedDir, { recursive: true });

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { port: 0, host: "127.0.0.1" },
  resolve: { conditions: ["academorix-source", "module", "browser", "development|production"] },
});
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1 });

async function raw(file) {
  const { data, info } = await sharp(file)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

const results = [];
const t0 = Date.now();
try {
  for (const venue of VENUES)
    for (const view of VIEWS) {
      if (ONLY[view] && !ONLY[view].includes(venue)) continue;
      const key = `${venue}-${view}`;
      const started = Date.now();
      await page.goto(`${url}?venue=${venue}&view=${view}`);
      const state = await page
        .waitForFunction(() => window.__pictureReady || window.__pictureError, null, {
          timeout: 120_000,
        })
        .then(() =>
          page.evaluate(() => ({
            error: window.__pictureError ?? null,
            info: window.__pictureInfo ?? null,
          })),
        );
      if (state.error) {
        results.push({ key, venue, view, status: "error", error: state.error });
        continue;
      }
      const shot = join(outDir, `${key}.png`);
      writeFileSync(shot, await page.screenshot({ type: "png" }));
      const approved = join(approvedDir, `${key}.webp`);
      const r = {
        key,
        venue,
        view,
        ms: Date.now() - started,
        buildMs: Math.round(state.info?.buildMs ?? 0),
        triangles: state.info?.counts?.triangles ?? null,
      };
      if (flag("approve")) {
        await sharp(shot).webp({ lossless: true, effort: 6 }).toFile(approved);
        results.push({ ...r, status: "approved" });
        continue;
      }
      if (!existsSync(approved)) {
        results.push({ ...r, status: "new" });
        continue;
      }
      const a = await raw(approved);
      const b = await raw(shot);
      if (a.w !== b.w || a.h !== b.h) {
        results.push({ ...r, status: "moved", diff: 1 });
        continue;
      }
      const diff = Buffer.alloc(b.data.length);
      let moved = 0;
      for (let i = 0; i < b.data.length; i += 3) {
        const d = Math.max(
          Math.abs(a.data[i] - b.data[i]),
          Math.abs(a.data[i + 1] - b.data[i + 1]),
          Math.abs(a.data[i + 2] - b.data[i + 2]),
        );
        if (d > CHANNEL) {
          moved++;
          diff[i] = 255;
          diff[i + 1] = 40;
          diff[i + 2] = 90;
        } else diff[i] = diff[i + 1] = diff[i + 2] = Math.round(b.data[i] * 0.25);
      }
      const ratio = moved / (b.data.length / 3);
      await sharp(diff, { raw: { width: b.w, height: b.h, channels: 3 } })
        .png()
        .toFile(join(outDir, `${key}-diff.png`));
      copyFileSync(approved, join(outDir, `${key}-approved.webp`));
      results.push({
        ...r,
        status: ratio > MOVED ? "moved" : "same",
        diff: Math.round(ratio * 10000) / 100,
      });
    }
} finally {
  await browser.close();
  await server.close();
}

const count = (s) => results.filter((r) => r.status === s).length;
const summary = {
  at: new Date().toISOString(),
  seconds: Math.round((Date.now() - t0) / 1000),
  total: results.length,
  same: count("same"),
  moved: count("moved"),
  new: count("new"),
  approved: count("approved"),
  errors: count("error"),
  results,
};
writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const row = (
  r,
) => `<section class="${r.status}"><h2>${esc(r.key)} <small>${esc(r.status)}${r.diff != null ? ` · ${r.diff}% of pixels differ` : ""}${r.buildMs ? ` · built in ${r.buildMs} ms` : ""}</small></h2>
<div class="grid">${r.status === "error" ? `<p>${esc(r.error)}</p>` : `${existsSync(join(outDir, `${r.key}-approved.webp`)) ? `<figure><img src="${r.key}-approved.webp" alt=""><figcaption>Approved</figcaption></figure>` : ""}<figure><img src="${r.key}.png" alt=""><figcaption>New</figcaption></figure>${r.status === "moved" || r.status === "same" ? `<figure><img src="${r.key}-diff.png" alt=""><figcaption>Difference</figcaption></figure>` : ""}`}</div></section>`;
writeFileSync(
  join(outDir, "report.html"),
  `<!doctype html><meta charset="utf-8"><title>Venue pictures</title><style>body{font:14px system-ui;margin:24px;background:#111;color:#eee}h1{font-size:20px}section{margin:0 0 28px}h2{font-size:15px;margin:0 0 8px}small{color:#aaa;font-weight:400}.moved h2{color:#ff7a7a}.new h2{color:#ffd166}.grid{display:flex;gap:8px;flex-wrap:wrap}figure{margin:0}img{width:480px;display:block;border-radius:6px}figcaption{color:#aaa;font-size:12px;margin-top:4px}</style>
<h1>Venue pictures · ${summary.total} pictures · ${summary.same} same · ${summary.moved} moved · ${summary.new} new · ${summary.approved} approved · ${summary.errors} errors · ${summary.seconds} s</h1>${results.map(row).join("")}`,
);
console.log(
  `venue pictures: ${summary.total} pictures, ${summary.same} same, ${summary.moved} moved, ${summary.new} new, ${summary.approved} approved, ${summary.errors} errors (${summary.seconds} s)`,
);
console.log(`report: ${join(outDir, "report.html")}`);
if (flag("blocking") && (summary.moved || summary.new || summary.errors)) process.exit(1);
