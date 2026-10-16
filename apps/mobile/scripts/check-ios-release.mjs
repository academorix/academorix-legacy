#!/usr/bin/env node
/**
 * Pre-flight for an iOS production build (REMAINING-TASKS 19.9, docs/MOBILE-RELEASE.md).
 * Run from `apps/mobile` before `eas workflow:run .eas/workflows/production.yml`:
 *
 *   pnpm --filter @academorix/mobile check:ios-release
 *
 * It reads `app.json` and `store.config.json` (nothing else, no network, no secrets) and fails
 * when the binary and the App Store listing disagree:
 *   - `version` equals `apple.version`, so the build can be picked on that App Store version
 *   - `ios.config.usesNonExemptEncryption` is `false` (export compliance answered by the binary)
 *   - `ios.usesAppleSignIn` is `true` (guideline 4.8: Apple sits next to Google and email)
 *   - the app icon file exists and is a 1024 x 1024 PNG (the build takes it from `app.json`)
 *   - `apple.release.automaticRelease` is `false` (release by hand after approval)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @param {{ appJson: any, storeConfig: any, iconSize: { width: number, height: number } | null }} input
 * @returns {string[]} one message per problem; empty when the build is ready to start
 */
export function checkIosRelease({ appJson, storeConfig, iconSize }) {
  const expo = appJson?.expo ?? {};
  const apple = storeConfig?.apple ?? {};
  const errors = [];

  if (!expo.version) errors.push("app.json: `expo.version` is missing");
  if (!apple.version) errors.push("store.config.json: `apple.version` is missing");
  if (expo.version && apple.version && expo.version !== apple.version) {
    errors.push(
      `version mismatch: app.json is ${expo.version}, store.config.json apple.version is ${apple.version}; keep them equal`,
    );
  }

  if (expo.ios?.config?.usesNonExemptEncryption !== false) {
    errors.push("app.json: `ios.config.usesNonExemptEncryption` must be false");
  }
  if (expo.ios?.usesAppleSignIn !== true) {
    errors.push("app.json: `ios.usesAppleSignIn` must be true (guideline 4.8, ADR 0009)");
  }

  const icon = expo.ios?.icon ?? expo.icon;
  if (!icon) {
    errors.push("app.json: no app icon (`ios.icon` or `icon`)");
  } else if (!iconSize) {
    errors.push(`app.json: icon file ${icon} does not exist or is not a PNG`);
  } else if (iconSize.width !== 1024 || iconSize.height !== 1024) {
    errors.push(
      `app.json: icon ${icon} is ${iconSize.width} x ${iconSize.height}; the App Store icon must be 1024 x 1024`,
    );
  }

  if (apple.release?.automaticRelease !== false) {
    errors.push("store.config.json: `apple.release.automaticRelease` must be false");
  }

  return errors;
}

/** Width and height from a PNG header, or `null` when the file is missing or not a PNG. */
export function readPngSize(path) {
  if (!existsSync(path)) return null;
  const head = readFileSync(path).subarray(0, 24);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (head.length < 24 || signature.some((byte, i) => head[i] !== byte)) return null;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const appJson = JSON.parse(readFileSync(join(root, "app.json"), "utf8"));
  const storeConfig = JSON.parse(readFileSync(join(root, "store.config.json"), "utf8"));
  const icon = appJson?.expo?.ios?.icon ?? appJson?.expo?.icon;
  const iconSize = icon ? readPngSize(join(root, icon)) : null;

  const errors = checkIosRelease({ appJson, storeConfig, iconSize });
  if (errors.length > 0) {
    console.error("\niOS release check failed:\n");
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(
    `iOS release check OK: version ${appJson.expo.version} matches the store listing, ` +
      "Apple sign-in on, export compliance answered, icon 1024 x 1024, manual release.",
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
