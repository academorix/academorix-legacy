#!/usr/bin/env node
/*
 * The help centre's link-preview cards: public/og/help-<lang>.png, 1200 x 630, one per language
 * (ACA-2093). Links pasted into X, WhatsApp, Slack and iMessage show these through `og:image`
 * (src/functions/seo.function.ts). Rendered in headless Chromium so Arabic is shaped by a real text engine, from the
 * help centre's own words (src/constants/copy.constant.ts), the brand colours (apps/academorix/landing lib/marketing/og/tokens.ts:
 * sRGB conversions of @academorix/brand tokens.css) and the self-hosted brand fonts. The look
 * follows the console's card (apps/academorix/console/public/og.png): Night ground, Volt eyebrow and edge,
 * Barlow Condensed italic capitals for the place name, the speed bars, the wordmark below.
 *
 *   node --experimental-transform-types --no-warnings --import ../../tools/scripts/ts-resolve.mjs \
 *     scripts/og-cards.mjs            (from apps/academorix/help; `pnpm --filter @academorix/help og:cards`)
 *
 * Needs Chromium from Playwright (apps/e2e). The PNGs are committed: run this only when the words
 * or the look change, then `scripts/__tests__/og-cards.test.mjs` checks their size and that every language
 * has one.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { COPY } from "../src/constants/copy.constant.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const font = (pkg, file) =>
  pathToFileURL(here(`../node_modules/@fontsource/${pkg}/files/${file}`)).href;
const brand = (file) => pathToFileURL(here(`../public/brand/${file}`)).href;

const COLORS = { night: "#090b08", chalk: "#f5f5f4", muted: "#abada9", volt: "#b5ff56" };

const FACES = `
@font-face{font-family:"Barlow Condensed";font-style:italic;font-weight:900;src:url(${font("barlow-condensed", "barlow-condensed-latin-900-italic.woff2")})}
@font-face{font-family:"Barlow";font-weight:500;src:url(${font("barlow", "barlow-latin-500-normal.woff2")})}
@font-face{font-family:"Barlow";font-weight:400;src:url(${font("barlow", "barlow-latin-400-normal.woff2")})}
@font-face{font-family:"Roboto Condensed";font-weight:800;src:url(${font("roboto-condensed", "roboto-condensed-cyrillic-800-normal.woff2")})}
@font-face{font-family:"Roboto";font-weight:400;src:url(${font("roboto", "roboto-cyrillic-400-normal.woff2")})}
@font-face{font-family:"Changa";font-weight:800;src:url(${font("changa", "changa-arabic-800-normal.woff2")})}
@font-face{font-family:"Tajawal";font-weight:500;src:url(${font("tajawal", "tajawal-arabic-500-normal.woff2")})}
@font-face{font-family:"Tajawal";font-weight:700;src:url(${font("tajawal", "tajawal-arabic-700-normal.woff2")})}
`;

const STACKS = {
  en: { display: '"Barlow Condensed"', text: '"Barlow"', logo: "logo-en.dark.svg" },
  ru: { display: '"Roboto Condensed"', text: '"Roboto"', logo: "logo-en.dark.svg" },
  ar: { display: '"Changa"', text: '"Tajawal"', logo: "wordmark-ar.dark.svg" },
};

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** One card as a page of exactly 1200 x 630 (RTL mirrors the edge, the eyebrow and the footer). */
function card(lang) {
  const copy = COPY[lang];
  const rtl = lang === "ar";
  const s = STACKS[lang];
  const caps = rtl ? "none" : "uppercase";
  return `<!doctype html><html lang="${lang}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>
${FACES}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:${COLORS.night};color:${COLORS.chalk};font-family:${s.text},sans-serif;position:relative}
.bars{position:absolute;inset:0;background:repeating-linear-gradient(105deg,transparent 0 58px,rgba(245,245,244,.045) 58px 62px)}
.edge{position:absolute;top:0;bottom:0;${rtl ? "left" : "right"}:0;width:20px;background:${COLORS.volt}}
.wrap{position:absolute;inset:0;padding:64px 84px 56px;display:flex;flex-direction:column}
.eyebrow{display:flex;align-items:center;gap:20px;color:${COLORS.volt};font-weight:700;font-size:28px;letter-spacing:${rtl ? "0" : ".16em"};text-transform:${caps}}
.eyebrow i{display:block;width:22px;height:40px;background:${COLORS.volt};transform:skewX(-10deg)}
h1{margin-top:auto;font-family:${s.display},sans-serif;font-weight:${rtl ? 800 : lang === "ru" ? 800 : 900};font-style:${rtl ? "normal" : "italic"};text-transform:${caps};font-size:${rtl ? 104 : lang === "ru" ? 92 : 118}px;line-height:1.02;letter-spacing:${rtl ? "0" : ".005em"}}
p{margin-top:28px;max-width:${lang === "ru" ? 980 : 880}px;color:${COLORS.muted};font-size:${lang === "ru" ? 30 : 33}px;line-height:1.3;font-weight:500}
.foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between}
.foot img{height:44px}
.foot span{color:${COLORS.muted};font-size:26px;font-weight:${rtl ? 500 : 400}}
</style></head><body><div class="bars"></div><div class="edge"></div><div class="wrap">
<div class="eyebrow"><i></i><span>${esc(copy.title)}</span></div>
<h1>${esc(copy.heroTitle)}</h1>
<p>${esc(copy.heroBody)}</p>
<div class="foot"><img src="${brand(s.logo)}" alt=""><span>Academorix ${esc(copy.title)}</span></div>
</div></body></html>`;
}

const need = createRequire(here("../../journeys/package.json"));
const { chromium } = need("@playwright/test");

const out = here("../public/og/");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const lang of Object.keys(STACKS)) {
    const file = here(`../public/og/.card-${lang}.html`);
    writeFileSync(file, card(lang));
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => document.fonts.ready);
    writeFileSync(here(`../public/og/help-${lang}.png`), await page.screenshot({ type: "png" }));
    console.log(`public/og/help-${lang}.png`);
    // The HTML is a build step, not an asset.
    rmSync(file);
  }
} finally {
  await browser.close();
}
