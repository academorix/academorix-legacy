#!/usr/bin/env node
/* The desktop release's layout on the download host: addresses, the updater feed, the manifest. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DOWNLOADS_URL,
  RELEASE_KEY_NAME,
  classify,
  channelPrefix,
  releaseManifest,
  releaseProblems,
  sumsFile,
  updaterManifest,
  versionedKey,
} from "../desktop-publish.mjs";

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

const LINUX = [
  built("Academorix_1.2.0_amd64.AppImage", "APPIMAGE-SIG"),
  built("Academorix_1.2.0_amd64.AppImage.asc"),
  built("Academorix_1.2.0_amd64.deb", "DEB-SIG"),
  built("Academorix_1.2.0_amd64.deb.asc"),
  built(RELEASE_KEY_NAME),
];

test("Linux packages, their GPG signatures and the release key have stable addresses", () => {
  assert.deepEqual(classify("Academorix_1.2.0_amd64.AppImage"), {
    os: "linux",
    arch: "x64",
    kind: "appimage",
    installer: true,
    stable: "linux/Academorix.AppImage",
  });
  assert.equal(classify("Academorix_1.2.0_amd64.deb").stable, "linux/Academorix.deb");
  const asc = classify("Academorix_1.2.0_amd64.deb.asc");
  assert.equal(asc.kind, "gpg-signature");
  assert.equal(asc.of, "deb");
  assert.equal(asc.installer, false);
  assert.equal(asc.stable, "linux/Academorix.deb.asc");
  assert.equal(classify("Academorix_1.2.0_amd64.AppImage.sig").kind, "signature");
  assert.equal(classify(RELEASE_KEY_NAME).stable, `linux/${RELEASE_KEY_NAME}`);
  assert.equal(classify(RELEASE_KEY_NAME).installer, false);
  // Only a Linux package has a GPG signature; any other .asc is ignored.
  assert.equal(classify("Academorix_1.2.0_universal.dmg.asc"), null);
  assert.equal(classify("notes.asc"), null);
});

test("Linux updates from the AppImage, or the .deb for a .deb install", () => {
  const feed = updaterManifest({
    version: "1.2.0",
    channel: "production",
    publishedAt: "x",
    notes: "",
    files: [...FILES, ...LINUX],
  });
  const appImage = `${DOWNLOADS_URL}/releases/1.2.0/Academorix_1.2.0_amd64.AppImage`;
  assert.deepEqual(feed.platforms["linux-x86_64"], { signature: "APPIMAGE-SIG", url: appImage });
  assert.deepEqual(feed.platforms["linux-x86_64-appimage"], {
    signature: "APPIMAGE-SIG",
    url: appImage,
  });
  assert.equal(feed.platforms["linux-x86_64-deb"].signature, "DEB-SIG");
});

test("the manifest lists the Linux packages last with their GPG signature and the key", () => {
  const manifest = releaseManifest({
    version: "1.2.0",
    channel: "staging",
    publishedAt: "x",
    files: [...FILES, ...LINUX],
  });
  const linux = manifest.installers.filter((i) => i.os === "linux");
  assert.deepEqual(
    linux.map((i) => i.name),
    ["Academorix_1.2.0_amd64.AppImage", "Academorix_1.2.0_amd64.deb"],
  );
  assert.equal(manifest.installers.at(-1).os, "linux");
  assert.equal(
    linux[0].gpgSignature,
    `${DOWNLOADS_URL}/staging/releases/1.2.0/Academorix_1.2.0_amd64.AppImage.asc`,
  );
  assert.equal(manifest.releaseKey, `${DOWNLOADS_URL}/staging/linux/${RELEASE_KEY_NAME}`);
  // Signatures and the key are not installers, nor in SHA256SUMS.
  assert.doesNotMatch(sumsFile([...FILES, ...LINUX]), /\.asc/);
  // A Mac-only release carries no key and no gpgSignature.
  const macWin = releaseManifest({
    version: "1.2.0",
    channel: "production",
    publishedAt: "x",
    files: FILES,
  });
  assert.equal(macWin.releaseKey, undefined);
  assert.ok(macWin.installers.every((i) => i.gpgSignature === undefined));
});

test("a production Linux package is never published without its GPG signature and key", () => {
  assert.deepEqual(releaseProblems({ channel: "production", files: [...FILES, ...LINUX] }), []);
  const noAsc = LINUX.filter((f) => f.name !== "Academorix_1.2.0_amd64.deb.asc");
  assert.match(
    releaseProblems({ channel: "production", files: [...FILES, ...noAsc] })[0],
    /amd64\.deb has no detached GPG signature/,
  );
  const noKey = LINUX.filter((f) => f.name !== RELEASE_KEY_NAME);
  assert.match(
    releaseProblems({ channel: "production", files: [...FILES, ...noKey] })[0],
    /release key/,
  );
  const noUpdaterSig = LINUX.map((f) => (f.name.endsWith(".AppImage") ? built(f.name) : f));
  assert.match(
    releaseProblems({ channel: "production", files: [...FILES, ...noUpdaterSig] })[0],
    /AppImage or its updater signature/,
  );
  // Linux is optional: a release without it is fine; staging may ship it unsigned.
  assert.deepEqual(releaseProblems({ channel: "production", files: FILES }), []);
  const unsigned = LINUX.filter((f) => !f.name.endsWith(".asc"));
  assert.deepEqual(releaseProblems({ channel: "staging", files: [...FILES, ...unsigned] }), []);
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
