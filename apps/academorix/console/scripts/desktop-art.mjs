#!/usr/bin/env node
/**
 * Desktop app art, built from the brand package so every binary has a source:
 *
 *   src-tauri/icons/*                       the app icon set (`tauri icon`) from the brand symbol
 *   src-tauri/icons/icon.ico                Windows icon, full-bleed tile (no macOS margin)
 *   src-tauri/icons/tray-template.png       monochrome macOS menu-bar icon (a template image)
 *   src-tauri/installer/dmg-background.tiff macOS DMG window background, 1x + 2x in one file
 *   src-tauri/installer/nsis-header.bmp     Windows installer header (150 × 57)
 *   src-tauri/installer/nsis-sidebar.bmp    Windows installer welcome / finish panel (164 × 314)
 *
 *   node apps/academorix/console/scripts/desktop-art.mjs
 *
 * Needs rsvg-convert + ImageMagick (`brew install librsvg imagemagick`), the same toolchain as
 * apps/academorix/mobile/src/content/store/graphics/generate.mjs; the DMG background also needs macOS `tiffutil`.
 * Colours and shapes are read from `packages/academorix/brand/assets` (never hand-drawn here):
 * the symbol, the English logo and the slash-field pattern tile.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const consoleDir = join(here, "..");
const tauriDir = join(consoleDir, "src-tauri");
const icons = join(tauriDir, "icons");
const installer = join(tauriDir, "installer");
const brand = join(consoleDir, "..", "..", "packages", "academorix", "brand", "assets");

const VOLT = "#B5FF56"; // logos/symbol-volt.svg
const NIGHT = "#090B08"; // patterns/slash-field-night.svg
const GRASS = "#3A7411"; // logos/symbol-grass-volt.svg
const CHALK = "#F5F5F4"; // logos/symbol-chalk.svg
const PAPER = "#F9FBF5"; // patterns/slash-field-paper.svg

const read = (file) => readFileSync(join(brand, file), "utf8");
/** The drawable inside a brand SVG (everything between the root tags). */
const inner = (svg) => svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const viewBox = (svg) =>
  svg
    .match(/viewBox="([^"]+)"/)[1]
    .split(/\s+/)
    .map(Number);

/** A brand SVG placed at (x, y), scaled to `width`; `fill` recolours a one-colour mark. */
function place(file, x, y, width, fill) {
  const src = read(file);
  const [, , vw, vh] = viewBox(src);
  const body = fill ? inner(src).replace(/fill="#[0-9A-Fa-f]{6}"/g, `fill="${fill}"`) : inner(src);
  return `<svg x="${x}" y="${y}" width="${width}" height="${(width * vh) / vw}" viewBox="0 0 ${vw} ${vh}">${body}</svg>`;
}

/** The slash-field tile (night ink) as a pattern fill over `w` × `h`. */
function slashField(w, h, scale = 1) {
  const tile = read("patterns/slash-field-night-ink.svg");
  const [, , tw, th] = viewBox(tile);
  return `<defs><pattern id="slash" width="${tw * scale}" height="${th * scale}" patternUnits="userSpaceOnUse"><g transform="scale(${scale})">${inner(tile)}</g></pattern></defs>
  <rect width="${w}" height="${h}" fill="${NIGHT}"/><rect width="${w}" height="${h}" fill="url(#slash)"/>`;
}

const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;

/**
 * The app icon: the symbol in Night on a Volt tile (the console's web icon, `public/icon-512.png`).
 * `margin` leaves the transparent border macOS expects around a Dock icon (824 of 1024).
 */
function appIcon(margin) {
  const size = 1024 - margin * 2;
  const radius = Math.round(size * 0.225);
  const mark = Math.round(size * 0.58);
  const at = Math.round((1024 - mark) / 2);
  return svg(
    1024,
    1024,
    `<rect x="${margin}" y="${margin}" width="${size}" height="${size}" rx="${radius}" fill="${VOLT}"/>
    ${place("logos/symbol-volt.svg", at, at, mark, NIGHT)}`,
  );
}

/** Menu-bar template: the symbol alone, black on clear; macOS tints it for light and dark bars. */
const trayTemplate = () => svg(64, 64, place("logos/symbol-volt.svg", 4, 4, 56, "#000000"));

/**
 * DMG window. `bundle.macOS.dmg.windowSize` is the whole Finder window, title bar included, so
 * the picture is drawn as tall as the window and everything that matters stays above
 * `DMG.safe`: the strip below it is plain pattern, there only so no title-bar height can show
 * an unpainted edge.
 *
 * The icons sit on a Grass band: Finder draws their names in black (light) or white (dark),
 * and both read on that mid tone (white 5.7:1, black 3.7:1). The app goes at (180, 236) and
 * Applications at (480, 236); the same numbers are in tauri.conf.json.
 *
 * Under the Applications link the picture carries its own folder, a little smaller than the
 * icon Finder draws over it. Finder normally hides it; where Finder shows only an empty
 * placeholder for the link (seen on macOS 26), the drop target still reads as a folder.
 */
const DMG = { w: 660, h: 470, safe: 400, iconY: 236, appX: 180, folderX: 480 };

function dmgFolder(cx, cy) {
  const [w, h] = [96, 70];
  const [x, y] = [cx - w / 2, cy - h / 2 + 4];
  return `<g>
    <path d="M${x} ${y + 6} a8 8 0 0 1 8 -8 h26 l10 10 h${w - 52} a8 8 0 0 1 8 8 v${h - 16} a8 8 0 0 1 -8 8 h-${w - 16} a8 8 0 0 1 -8 -8 Z" fill="${CHALK}" fill-opacity="0.92"/>
    ${place("logos/symbol-volt.svg", cx - 17, y + 22, 34, GRASS)}
  </g>`;
}

function dmgBackground() {
  const { w, h, iconY, appX, folderX } = DMG;
  const band = { y: iconY - 104, h: 216 };
  const mid = (appX + folderX) / 2;
  return svg(
    w,
    h,
    `${slashField(w, h)}
    ${place("logos/logo-en-dark.svg", (w - 236) / 2, 46, 236)}
    <rect y="${band.y}" width="${w}" height="${band.h}" fill="${GRASS}"/>
    <rect y="${band.y}" width="${w}" height="3" fill="${VOLT}"/>
    <rect y="${band.y + band.h - 3}" width="${w}" height="3" fill="${VOLT}"/>
    <g fill="${CHALK}">
      <rect x="${mid - 54}" y="${iconY - 5}" width="84" height="10"/>
      <polygon points="${mid + 26},${iconY - 22} ${mid + 56},${iconY} ${mid + 26},${iconY + 22}"/>
    </g>
    ${dmgFolder(folderX, iconY)}`,
  );
}

/** NSIS welcome / finish panel, 164 × 314: pattern ground, the symbol, a Volt keyline. */
const nsisSidebar = () =>
  svg(
    164,
    314,
    `${slashField(164, 314, 0.75)}
    ${place("logos/symbol-volt.svg", 42, 96, 80)}
    <rect y="308" width="164" height="6" fill="${VOLT}"/>`,
  );

/** NSIS page header, 150 × 57, on the installer's light header bar. */
const nsisHeader = () =>
  svg(
    150,
    57,
    `<rect width="150" height="57" fill="${PAPER}"/>${place("logos/logo-en-light.svg", 12, 19, 126)}`,
  );

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });

const tmp = mkdtempSync(join(tmpdir(), "desktop-art-"));
try {
  mkdirSync(installer, { recursive: true });
  const render = (name, source, scale = 1) => {
    const file = join(tmp, `${name}.svg`);
    writeFileSync(file, source);
    const out = join(tmp, `${name}${scale === 1 ? "" : `@${scale}x`}.png`);
    run("rsvg-convert", ["--zoom", String(scale), "-o", out, file]);
    return out;
  };

  // 1. The icon set. `tauri icon` writes every PNG size, the .icns and an .ico.
  const source = render("app-icon", appIcon(100));
  run("pnpm", ["exec", "tauri", "icon", source, "-o", icons], { cwd: consoleDir });
  // Phone icons are the mobile app's business (apps/academorix/mobile), not this shell's.
  for (const extra of ["android", "ios"])
    rmSync(join(icons, extra), { recursive: true, force: true });
  // Windows draws the icon edge to edge, so its .ico comes from the tile without the margin.
  run("magick", [
    render("app-icon-bleed", appIcon(0)),
    "-define",
    "icon:auto-resize=256,64,48,32,24,16",
    join(icons, "icon.ico"),
  ]);
  run("magick", [
    render("tray-template", trayTemplate()),
    `PNG32:${join(icons, "tray-template.png")}`,
  ]);

  // 2. Installer art. One TIFF carries the 1x and 2x DMG backgrounds, so Retina stays sharp.
  const dmg = dmgBackground();
  const [bg1, bg2] = [render("dmg-background", dmg), render("dmg-background", dmg, 2)];
  if (process.platform === "darwin") {
    // sips stamps the resolution tiffutil needs to pair the two (72 and 144 dpi).
    run("sips", ["-s", "dpiWidth", "144", "-s", "dpiHeight", "144", bg2], { stdio: "ignore" });
    run("tiffutil", ["-cathidpicheck", bg1, bg2, "-out", join(installer, "dmg-background.tiff")]);
  } else {
    console.warn("dmg-background.tiff needs macOS tiffutil; left as it is.");
  }
  // NSIS reads 24-bit BMPs only.
  run("magick", [
    render("nsis-header", nsisHeader()),
    `BMP3:${join(installer, "nsis-header.bmp")}`,
  ]);
  run("magick", [
    render("nsis-sidebar", nsisSidebar()),
    `BMP3:${join(installer, "nsis-sidebar.bmp")}`,
  ]);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
