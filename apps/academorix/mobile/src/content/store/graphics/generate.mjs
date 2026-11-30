#!/usr/bin/env node
/**
 * Google Play store graphics, built from the brand's own assets so they stay reproducible:
 *   icon-512.png              512×512, opaque RGB (Play rejects alpha), from src/assets/brand/icon.png
 *   feature-graphic-en.png    1024×500, logo + `apple.info.en-US.subtitle` from store.config.json
 *   feature-graphic-ar.png    1024×500, Arabic wordmark + symbol + `ar-SA.subtitle`
 *
 *   node apps/academorix/mobile/src/content/store/graphics/generate.mjs
 *
 * Needs rsvg-convert + ImageMagick (`brew install librsvg imagemagick`), the same toolchain as
 * scripts/tab-icons.mjs, and `pnpm install` (taglines use the app's @expo-google-fonts files).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const mobile = join(here, "..", "..", "..", "..");
const logos = join(mobile, "..", "..", "packages", "academorix", "brand", "assets", "logos");
const fonts = join(mobile, "node_modules", "@expo-google-fonts");
const info = JSON.parse(readFileSync(join(mobile, "store.config.json"), "utf8")).apple.info;

const NIGHT = "#090B08"; // app.json splash dark background
const CHALK = "#F5F5F4";
const INK = "#1C1D1A"; // packages/academorix/brand/assets/patterns/lanes-night-ink.svg
const W = 1024;
const H = 500;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Places a brand SVG file as a nested <svg> at (x, y) scaled to `width` (aspect from viewBox). */
function place(file, x, y, width) {
  const src = readFileSync(join(logos, file), "utf8");
  const [, , vw, vh] = src
    .match(/viewBox="([^"]+)"/)[1]
    .split(/\s+/)
    .map(Number);
  const height = (width * vh) / vw;
  return {
    height,
    svg: src.replace("<svg ", `<svg x="${x}" y="${y}" width="${width}" height="${height}" `),
  };
}

/** Lanes pattern from the brand (night ink), tiled across the ground. */
const ground = `
  <defs><pattern id="lanes" width="120" height="48" patternUnits="userSpaceOnUse">
    <rect width="120" height="2" fill="${INK}"/><rect y="24" width="120" height="2" fill="${INK}"/>
    <polygon points="22.4,8 26.3,8 23.9,20 20,20" fill="${INK}"/>
    <polygon points="82.4,32 86.3,32 83.9,44 80,44" fill="${INK}"/>
  </pattern></defs>
  <rect width="${W}" height="${H}" fill="${NIGHT}"/><rect width="${W}" height="${H}" fill="url(#lanes)"/>`;

function featureEn() {
  const logo = place("logo-en-dark.svg", 152, 170, 720);
  const ty = 170 + logo.height + 78;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${ground}${logo.svg}
  <text x="${W / 2}" y="${ty}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700"
    font-size="48" fill="${CHALK}">${esc(info["en-US"].subtitle.toUpperCase())}</text></svg>`;
}

function featureAr() {
  // RTL: the symbol leads on the right, the Arabic wordmark (with its slash) follows to the left.
  const word = place("wordmark-ar-dark.svg", 172, 150, 520);
  const sym = place("symbol-volt.svg", 712, 150 + (word.height - 140) / 2, 140);
  const ty = 150 + word.height + 82;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${ground}${word.svg}${sym.svg}
  <text x="${W / 2}" y="${ty}" text-anchor="middle" direction="rtl" font-family="Changa" font-weight="700"
    font-size="46" fill="${CHALK}">${esc(info["ar-SA"].subtitle)}</text></svg>`;
}

const tmp = mkdtempSync(join(tmpdir(), "play-graphics-"));
try {
  // Point fontconfig at the app's own font files so rsvg renders the brand faces, not a fallback.
  const conf = join(tmp, "fonts.conf");
  writeFileSync(
    conf,
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
    <dir>${join(fonts, "barlow-condensed", "700Bold")}</dir><dir>${join(fonts, "changa", "700Bold")}</dir>
    <cachedir>${join(tmp, "cache")}</cachedir></fontconfig>`,
  );
  // PANGOCAIRO_BACKEND=fc: Homebrew pango defaults to CoreText on macOS, which ignores fontconfig.
  const env = { ...process.env, FONTCONFIG_FILE: conf, PANGOCAIRO_BACKEND: "fc" };
  for (const [name, svg] of [
    ["feature-graphic-en", featureEn()],
    ["feature-graphic-ar", featureAr()],
  ]) {
    const file = join(tmp, `${name}.svg`);
    writeFileSync(file, svg);
    execFileSync(
      "rsvg-convert",
      ["-w", String(W), "-h", String(H), "-o", join(tmp, `${name}.png`), file],
      { env },
    );
    // Flatten to opaque 24-bit RGB: Play rejects alpha in the feature graphic.
    execFileSync("magick", [
      join(tmp, `${name}.png`),
      "-background",
      NIGHT,
      "-alpha",
      "remove",
      "-alpha",
      "off",
      "-strip",
      `PNG24:${join(here, `${name}.png`)}`,
    ]);
  }
  execFileSync("magick", [
    join(mobile, "src", "src", "assets", "brand", "icon.png"),
    "-resize",
    "512x512",
    "-alpha",
    "off",
    "-strip",
    `PNG24:${join(here, "icon-512.png")}`,
  ]);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// Self-check: exact sizes and no alpha channel, or Play Console refuses the upload.
for (const [f, size] of [
  ["icon-512.png", "512x512"],
  ["feature-graphic-en.png", "1024x500"],
  ["feature-graphic-ar.png", "1024x500"],
]) {
  const [dims, channels] = execFileSync("magick", [
    "identify",
    "-format",
    "%wx%h %[channels]",
    join(here, f),
  ])
    .toString()
    .split(" ");
  if (dims !== size || channels.includes("a"))
    throw new Error(`${f}: ${dims} ${channels}, want ${size} without alpha`);
  process.stdout.write(`${f}  ${dims}  ${channels}\n`);
}
