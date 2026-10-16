#!/usr/bin/env node
/* Backlog 3D.13: the download list the release workflow publishes for the landing's /download page. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { RELEASE_REPO, buildDownloads } from "./desktop-release.mjs";

const sha = (c) => c.repeat(64);

test("every installer is listed with its checksum, size and a release-host link", () => {
  const d = buildDownloads({
    version: "1.4.2",
    tag: "desktop-v1.4.2",
    entries: [
      { name: "Academorix Console_1.4.2_universal.dmg", sha256: sha("a"), bytes: 100 },
      { name: "Academorix Console_1.4.2_x64_en-US.msi", sha256: sha("b"), bytes: 200 },
      { name: "Academorix Console_1.4.2_x64-setup.exe", sha256: sha("c"), bytes: 300 },
      { name: "Academorix Console_1.4.2_amd64.AppImage", sha256: sha("d"), bytes: 400 },
      { name: "Academorix Console_1.4.2_amd64.deb", sha256: sha("e"), bytes: 500 },
    ],
  });
  assert.equal(d.version, "1.4.2");
  assert.deepEqual(d.files.map((f) => f.os).sort(), [
    "linux",
    "linux",
    "macos",
    "windows",
    "windows",
  ]);
  const dmg = d.files.find((f) => f.url.endsWith(".dmg"));
  assert.equal(dmg.sha256, sha("a"));
  assert.equal(dmg.bytes, 100);
  assert.equal(
    dmg.url,
    `https://github.com/${RELEASE_REPO}/releases/download/desktop-v1.4.2/Academorix%20Console_1.4.2_universal.dmg`,
  );
});

test("the updater's files and signatures are not installers", () => {
  const d = buildDownloads({
    version: "1.0.0",
    tag: "desktop-v1.0.0",
    entries: [
      { name: "latest.json", sha256: sha("a"), bytes: 1 },
      { name: "Academorix Console.app.tar.gz", sha256: sha("b"), bytes: 2 },
      { name: "Academorix Console.app.tar.gz.sig", sha256: sha("c"), bytes: 3 },
      { name: "Academorix Console_1.0.0_amd64.deb", sha256: sha("d"), bytes: 4 },
    ],
  });
  assert.equal(d.files.length, 1);
  assert.equal(d.files[0].os, "linux");
});

test("a detached signature is linked only for the files that have one", () => {
  const d = buildDownloads({
    version: "1.0.0",
    tag: "desktop-v1.0.0",
    entries: [
      { name: "a_amd64.deb", sha256: sha("a"), bytes: 1 },
      { name: "b_amd64.AppImage", sha256: sha("b"), bytes: 2 },
    ],
    signatures: new Set(["a_amd64.deb"]),
  });
  assert.ok(
    d.files.find((f) => f.url.endsWith("a_amd64.deb")).signature.endsWith("a_amd64.deb.asc"),
  );
  assert.equal(d.files.find((f) => f.url.endsWith("b_amd64.AppImage")).signature, undefined);
});

test("a release with no installer is an error, never an empty list", () => {
  assert.throws(
    () =>
      buildDownloads({
        version: "1.0.0",
        tag: "t",
        entries: [{ name: "latest.json", sha256: sha("a"), bytes: 1 }],
      }),
    /no installers/,
  );
});

test("the workflow publishes downloads.json before it promotes the release", () => {
  const yml = readFileSync(
    new URL("../../../.github/workflows/desktop-release.yml", import.meta.url),
    "utf8",
  );
  const build = yml.indexOf('desktop-release.mjs" downloads');
  const promote = yml.indexOf("Promote to the latest release");
  assert.ok(build > 0 && promote > build);
});
