#!/usr/bin/env node
/* The desktop release's layout on the download host: addresses, the updater feed, the manifest. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DOWNLOADS_URL,
  classify,
  channelPrefix,
  releaseManifest,
  releaseProblems,
  sumsFile,
  updaterManifest,
  versionedKey,
} from "./desktop-publish.mjs";

const HEX = "a".repeat(64);
const built = (name, signature) => ({ name, sha256: HEX, signature });
const FILES = [
  built("Academorix_1.2.0_universal.dmg"),
  built("Academorix.app.tar.gz", "MAC-SIG\n"),
  built("Academorix_1.2.0_x64-setup.exe", "WIN-SIG"),
  built("Academorix_1.2.0_arm64-setup.exe", "ARM-SIG"),
  built("Academorix_1.2.0_x64_en-US.msi", "MSI-SIG"),
];

test("files are known by their names, and the stable addresses never carry a version", () => {
  assert.deepEqual(classify("Academorix_1.2.0_universal.dmg"), {
    os: "macos",
    arch: "universal",
    kind: "dmg",
    installer: true,
    stable: "mac/Academorix.dmg",
  });
  assert.equal(classify("Academorix_1.2.0_x64-setup.exe").stable, "windows/Academorix-setup.exe");
  assert.equal(
    classify("Academorix_1.2.0_arm64-setup.exe").stable,
    "windows/Academorix-arm64-setup.exe",
  );
  assert.equal(classify("Academorix_1.2.0_arm64_en-US.msi").arch, "arm64");
  assert.equal(classify("Academorix.app.tar.gz").installer, false);
  assert.equal(classify("Academorix.app.tar.gz.sig").kind, "signature");
  assert.equal(classify("Academorix_1.2.0_x64-setup.exe.sig").stable, null);
  assert.equal(classify("latest.json"), null);
  assert.equal(classify("build.log"), null);
});

test("production sits at the root, staging under its own folder, names without spaces", () => {
  assert.equal(channelPrefix("production"), "");
  assert.equal(channelPrefix("staging"), "staging/");
  assert.throws(() => channelPrefix("nightly"));
  assert.equal(
    versionedKey("production", "1.2.0", "Academorix_1.2.0_universal.dmg"),
    "releases/1.2.0/Academorix_1.2.0_universal.dmg",
  );
  assert.equal(
    versionedKey("staging", "1.2.0-7", "Academorix Staging_1.2.0-7_universal.dmg"),
    "staging/releases/1.2.0-7/Academorix.Staging_1.2.0-7_universal.dmg",
  );
});

test("the updater feed points every platform at its immutable file, signature inline", () => {
  const feed = updaterManifest({
    version: "1.2.0",
    channel: "production",
    publishedAt: "2026-11-12T00:00:00.000Z",
    notes: "Academorix 1.2.0",
    files: FILES,
  });
  assert.equal(feed.version, "1.2.0");
  assert.equal(feed.pub_date, "2026-11-12T00:00:00.000Z");
  const mac = `${DOWNLOADS_URL}/releases/1.2.0/Academorix.app.tar.gz`;
  assert.deepEqual(feed.platforms["darwin-aarch64"], { signature: "MAC-SIG", url: mac });
  assert.deepEqual(feed.platforms["darwin-x86_64"], { signature: "MAC-SIG", url: mac });
  assert.equal(
    feed.platforms["windows-x86_64"].url,
    `${DOWNLOADS_URL}/releases/1.2.0/Academorix_1.2.0_x64-setup.exe`,
  );
  assert.equal(feed.platforms["windows-aarch64"].signature, "ARM-SIG");
  // A file without a signature is never offered as an update.
  const unsigned = updaterManifest({
    version: "1.2.0",
    channel: "production",
    publishedAt: "x",
    notes: "",
    files: [built("Academorix.app.tar.gz")],
  });
  assert.deepEqual(unsigned.platforms, {});
});

test("the landing's manifest lists installers only, Mac first, with their SHA-256", () => {
  const manifest = releaseManifest({
    version: "1.2.0",
    channel: "production",
    publishedAt: "2026-11-12T00:00:00.000Z",
    files: FILES,
  });
  assert.deepEqual(
    manifest.installers.map((i) => [i.os, i.arch, i.name]),
    [
      ["macos", "universal", "Academorix_1.2.0_universal.dmg"],
      ["windows", "arm64", "Academorix_1.2.0_arm64-setup.exe"],
      ["windows", "x64", "Academorix_1.2.0_x64-setup.exe"],
      ["windows", "x64", "Academorix_1.2.0_x64_en-US.msi"],
    ],
  );
  for (const i of manifest.installers) {
    assert.ok(i.url.startsWith(`${DOWNLOADS_URL}/releases/1.2.0/`));
    assert.equal(i.sha256, HEX);
  }
  assert.match(sumsFile(FILES), new RegExp(`^${HEX}  Academorix_1\\.2\\.0_arm64-setup\\.exe\\n`));
  assert.doesNotMatch(sumsFile(FILES), /app\.tar\.gz/);
});

test("a release without the Mac image or a signed updater bundle is refused", () => {
  assert.deepEqual(releaseProblems({ channel: "production", files: FILES }), []);
  const noMac = FILES.filter((f) => !f.name.endsWith(".dmg"));
  assert.match(releaseProblems({ channel: "production", files: noMac })[0], /Mac disk image/);
  const noSig = FILES.map((f) => (f.name.endsWith(".tar.gz") ? built(f.name) : f));
  assert.match(releaseProblems({ channel: "production", files: noSig })[0], /Mac updater/);
  const macOnly = FILES.slice(0, 2);
  assert.match(releaseProblems({ channel: "production", files: macOnly })[0], /Windows x64/);
  // Staging may be a Mac-only run.
  assert.deepEqual(releaseProblems({ channel: "staging", files: macOnly }), []);
});
