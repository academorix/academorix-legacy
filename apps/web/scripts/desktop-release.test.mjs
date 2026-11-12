/**
 * 3D.13: `/download`'s desktop installers (lib/marketing/desktop-release.ts): reading the
 * release manifest on our download host, and which stable address each button opens.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { parseRelease, primaryInstallers } = await import("../lib/marketing/desktop-release.ts");
const { DESKTOP_DOWNLOADS, DOWNLOADS_URL } = await import("../lib/marketing/site.ts");

const HEX = "a".repeat(64);
const file = (os, name, extra = {}) => ({
  os,
  name,
  url: `${DOWNLOADS_URL}/releases/1.2.0/${name}`,
  sha256: HEX,
  ...extra,
});

test("the download host is ours and the installer addresses are stable", () => {
  assert.equal(DOWNLOADS_URL, "https://downloads.academorix.com");
  assert.equal(DESKTOP_DOWNLOADS.mac, "https://downloads.academorix.com/mac/Academorix.dmg");
  assert.equal(
    DESKTOP_DOWNLOADS.windows,
    "https://downloads.academorix.com/windows/Academorix-setup.exe",
  );
  assert.equal(DESKTOP_DOWNLOADS.manifest, "https://downloads.academorix.com/release.json");
});

test("parseRelease keeps well-formed files on our host, in OS order, with their checksum", () => {
  const out = parseRelease({
    version: "1.2.0",
    installers: [
      file("windows", "Academorix_1.2.0_x64-setup.exe", { sha256: "A".repeat(64) }),
      file("macos", "Academorix_1.2.0_universal.dmg"),
      file("windows", "Academorix_1.2.0_arm64-setup.exe", { sha256: "nope" }),
      { os: "macos", name: "evil.dmg", url: "https://evil.example/evil.dmg" },
      { os: "amiga", name: "x", url: `${DOWNLOADS_URL}/x` },
      null,
    ],
  });
  assert.equal(out.version, "1.2.0");
  assert.deepEqual(
    out.installers.map((i) => [i.os, i.name, i.sha256]),
    [
      ["macos", "Academorix_1.2.0_universal.dmg", HEX],
      ["windows", "Academorix_1.2.0_x64-setup.exe", HEX],
      ["windows", "Academorix_1.2.0_arm64-setup.exe", undefined],
    ],
  );
});

test("parseRelease answers nothing for a missing or malformed manifest", () => {
  for (const bad of [null, "x", {}, { version: "1.2.0" }, { version: "latest", installers: [] }])
    assert.equal(parseRelease(bad), undefined);
  assert.equal(parseRelease({ version: "1.2.0", installers: [] }), undefined);
});

test("primaryInstallers opens the stable addresses, and only for what the release holds", () => {
  const release = parseRelease({
    version: "1.2.0",
    installers: [
      file("macos", "Academorix_1.2.0_universal.dmg"),
      file("windows", "Academorix_1.2.0_arm64-setup.exe"),
      file("windows", "Academorix_1.2.0_x64-setup.exe"),
    ],
  });
  assert.deepEqual(primaryInstallers(release), {
    mac: DESKTOP_DOWNLOADS.mac,
    windows: DESKTOP_DOWNLOADS.windows,
  });
  // A Mac-only release: Windows still says "Coming soon".
  const macOnly = parseRelease({
    version: "1.2.0",
    installers: [file("macos", "Academorix_1.2.0_universal.dmg")],
  });
  assert.deepEqual(primaryInstallers(macOnly), { mac: DESKTOP_DOWNLOADS.mac, windows: undefined });
  // No release yet: nothing to link.
  assert.deepEqual(primaryInstallers(undefined), { mac: undefined, windows: undefined });
});
