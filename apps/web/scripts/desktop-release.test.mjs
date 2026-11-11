/**
 * 3D.13: `/download`'s desktop installers (lib/marketing/desktop-release.ts) — picking the
 * production release, matching installers by suffix and their SHA-256 from SHA256SUMS files.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { installersOf, parseSums, pickRelease, primaryInstallers } =
  await import("../lib/marketing/desktop-release.ts");

const HEX = "a".repeat(64);
const asset = (name) => ({ name, browser_download_url: `https://dl.example/${name}` });

test("parseSums reads sha256sum lines (text and binary mode) and skips the rest", () => {
  const sums = parseSums(
    `${HEX}  Academorix.Console_1.2.0_universal.dmg\r\n${"B".repeat(64)} *app.msi\nnot a line\n`,
  );
  assert.equal(sums.get("Academorix.Console_1.2.0_universal.dmg"), HEX);
  assert.equal(sums.get("app.msi"), "b".repeat(64));
  assert.equal(sums.size, 2);
});

test("pickRelease skips drafts, staging prereleases and other tags", () => {
  const r = (tag_name, draft = false, prerelease = false) => ({
    tag_name,
    draft,
    prerelease,
    assets: [],
  });
  const picked = pickRelease([
    r("desktop-staging", false, true),
    r("desktop-v1.3.0", true),
    r("mobile-v2.0.0"),
    r("desktop-v1.2.0"),
    r("desktop-v1.1.0"),
  ]);
  assert.equal(picked?.tag_name, "desktop-v1.2.0");
  assert.equal(pickRelease([r("desktop-staging", false, true)]), undefined);
});

test("installersOf keeps installers only, in OS order, with their checksum when listed", () => {
  const release = {
    tag_name: "desktop-v1.2.0",
    draft: false,
    prerelease: false,
    assets: [
      asset("latest.json"),
      asset("Academorix.Console_1.2.0_amd64.AppImage"),
      asset("Academorix.Console_1.2.0_amd64.AppImage.sig"),
      asset("Academorix.Console_universal.app.tar.gz"),
      asset("Academorix.Console_1.2.0_x64-setup.exe"),
      asset("Academorix.Console_1.2.0_universal.dmg"),
      asset("SHA256SUMS-macos.txt"),
    ],
  };
  const out = installersOf(release, new Map([["Academorix.Console_1.2.0_universal.dmg", HEX]]));
  assert.equal(out.version, "1.2.0");
  assert.deepEqual(
    out.installers.map((i) => [i.os, i.name, i.sha256]),
    [
      ["macos", "Academorix.Console_1.2.0_universal.dmg", HEX],
      ["windows", "Academorix.Console_1.2.0_x64-setup.exe", undefined],
      ["linux", "Academorix.Console_1.2.0_amd64.AppImage", undefined],
    ],
  );
});

test("primaryInstallers picks the universal dmg and the x64 setup program, never an arm64 build", () => {
  const f = (os, name) => ({ os, name, url: `https://dl.example/${name}` });
  const release = {
    version: "1.2.0",
    installers: [
      f("macos", "Academorix.Console_1.2.0_universal.dmg"),
      f("windows", "Academorix.Console_1.2.0_arm64_en-US.msi"),
      f("windows", "Academorix.Console_1.2.0_x64_en-US.msi"),
      f("windows", "Academorix.Console_1.2.0_arm64-setup.exe"),
      f("windows", "Academorix.Console_1.2.0_x64-setup.exe"),
    ],
  };
  assert.deepEqual(primaryInstallers(release), {
    mac: "https://dl.example/Academorix.Console_1.2.0_universal.dmg",
    windows: "https://dl.example/Academorix.Console_1.2.0_x64-setup.exe",
  });
  // No release yet: nothing to link, so the buttons say "Coming soon".
  assert.deepEqual(primaryInstallers(undefined), { mac: undefined, windows: undefined });
});
