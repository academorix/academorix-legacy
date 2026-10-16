#!/usr/bin/env node
/*
 * Backlog 3D.12: the desktop release decisions — version tie to the console release, channels,
 * updater endpoints — and that the committed Tauri configs agree with them.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  RELEASE_REPO,
  STAGING_TAG,
  resolveRelease,
  stampVersion,
  updaterEndpoint,
  verifyManifest,
  REQUIRED_PLATFORMS,
} from "./desktop-release.mjs";

const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));

test("production: the version is the console version and the tag is desktop-v<version>", () => {
  const r = resolveRelease({ channel: "production", baseVersion: "1.4.2" });
  assert.equal(r.version, "1.4.2");
  assert.equal(r.tag, "desktop-v1.4.2");
  assert.equal(r.prerelease, false);
  assert.equal(
    r.endpoint,
    `https://github.com/${RELEASE_REPO}/releases/latest/download/latest.json`,
  );
});

test("production: a pushed tag must match the console version", () => {
  const ok = resolveRelease({
    channel: "production",
    refType: "tag",
    refName: "desktop-v1.4.2",
    baseVersion: "1.4.2",
  });
  assert.equal(ok.tag, "desktop-v1.4.2");
  assert.throws(
    () =>
      resolveRelease({
        channel: "production",
        refType: "tag",
        refName: "desktop-v1.4.3",
        baseVersion: "1.4.2",
      }),
    /does not match the console version 1\.4\.2/,
  );
  // A branch dispatch has no tag to check.
  assert.doesNotThrow(() =>
    resolveRelease({
      channel: "production",
      refType: "branch",
      refName: "main",
      baseVersion: "1.4.2",
    }),
  );
});

test("staging: a numeric pre-release of the console version in the rolling release", () => {
  const r = resolveRelease({ channel: "staging", baseVersion: "1.4.2", runNumber: "57" });
  assert.equal(r.version, "1.4.2-57");
  assert.equal(r.tag, STAGING_TAG);
  assert.equal(r.prerelease, true);
  assert.equal(
    r.endpoint,
    `https://github.com/${RELEASE_REPO}/releases/download/${STAGING_TAG}/latest.json`,
  );
});

test("staging build numbers must fit the Windows MSI limit", () => {
  for (const bad of ["0", "-1", "1.5", "abc", "", undefined, "65536"])
    assert.throws(
      () => resolveRelease({ channel: "staging", baseVersion: "1.0.0", runNumber: bad }),
      /not usable as a staging build number/,
      String(bad),
    );
  assert.equal(
    resolveRelease({ channel: "staging", baseVersion: "1.0.0", runNumber: 65535 }).version,
    "1.0.0-65535",
  );
});

test("an unknown channel or a pre-release console version is refused", () => {
  assert.throws(() => resolveRelease({ channel: "beta", baseVersion: "1.0.0" }), /channel must be/);
  assert.throws(() => updaterEndpoint("beta"), /channel must be/);
  assert.throws(
    () => resolveRelease({ channel: "production", baseVersion: "1.0.0-rc.1" }),
    /plain x\.y\.z/,
  );
});

test("stampVersion changes the version and nothing else", () => {
  const before = '{"productName":"X","version":"../package.json","bundle":{"active":true}}';
  const after = JSON.parse(stampVersion(before, "2.0.0-9"));
  assert.deepEqual(after, { productName: "X", version: "2.0.0-9", bundle: { active: true } });
  assert.deepEqual(Object.keys(after), ["productName", "version", "bundle"]);
});

test("verifyManifest holds a release back until every platform is signed and from this release", () => {
  const tag = "desktop-v1.4.2";
  const entry = (sig = "sig") => ({
    signature: sig,
    url: `https://github.com/${RELEASE_REPO}/releases/download/${tag}/x`,
  });
  const good = {
    version: "1.4.2",
    platforms: Object.fromEntries(REQUIRED_PLATFORMS.map((k) => [k, entry()])),
  };
  assert.deepEqual(verifyManifest(good, { version: "1.4.2", tag }), []);

  const { "windows-x86_64": _gone, ...partial } = good.platforms;
  assert.match(
    verifyManifest({ ...good, platforms: partial }, { version: "1.4.2", tag }).join(),
    /windows-x86_64 is missing/,
  );
  assert.match(verifyManifest(good, { version: "1.4.3", tag }).join(), /is not 1\.4\.3/);
  assert.match(
    verifyManifest(
      { ...good, platforms: { ...good.platforms, "linux-x86_64": entry("") } },
      { version: "1.4.2", tag },
    ).join(),
    /linux-x86_64 has no signature/,
  );
  assert.match(
    verifyManifest(
      {
        ...good,
        platforms: {
          ...good.platforms,
          "darwin-aarch64": { signature: "s", url: "https://cdn.example/x" },
        },
      },
      { version: "1.4.2", tag },
    ).join(),
    /darwin-aarch64 does not download from/,
  );
  assert.ok(verifyManifest(null, { version: "1.4.2", tag }).length > 0);
});

test("the committed configs agree with the release rules", () => {
  const conf = json("../src-tauri/tauri.conf.json");
  const staging = json("../src-tauri/tauri.staging.conf.json");
  const release = json("../src-tauri/tauri.release.conf.json");

  // Local builds follow the console release; CI stamps the resolved value.
  assert.equal(conf.version, "../package.json");
  assert.deepEqual(conf.plugins.updater.endpoints, [updaterEndpoint("production")]);
  assert.deepEqual(staging.plugins.updater.endpoints, [updaterEndpoint("staging")]);
  // Staging installs next to production.
  assert.notEqual(staging.identifier, conf.identifier);
  assert.notEqual(staging.productName, conf.productName);
  // Signed update bundles only when the release pipeline asks (local builds have no signing key).
  assert.equal(release.bundle.createUpdaterArtifacts, true);
  assert.equal(conf.bundle.createUpdaterArtifacts, undefined);
  // The public key is baked in by the build (ACADEMORIX_UPDATER_PUBKEY), never committed.
  assert.equal(conf.plugins.updater.pubkey, "");
  assert.equal("pubkey" in (staging.plugins.updater ?? {}), false);
});

test("the workflow ships to GitHub Releases only and covers the three desktop OSes", () => {
  const yml = readFileSync(
    new URL("../../../.github/workflows/desktop-release.yml", import.meta.url),
    "utf8",
  );
  for (const os of ["macos-latest", "windows-latest", "ubuntu-22.04"])
    assert.ok(yml.includes(`os: ${os}`), os);
  assert.ok(yml.includes("--target universal-apple-darwin"));
  assert.ok(yml.includes("tauri-apps/tauri-action@v1"));
  assert.ok(yml.includes("ACADEMORIX_UPDATER_PUBKEY"));
  assert.ok(yml.includes("tauri.release.conf.json"));
  assert.ok(yml.includes("tauri.staging.conf.json"));
  // Executable lines only: the header comments may name what is not allowed.
  const code = yml
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n");
  assert.doesNotMatch(code, /cloudflare|r2\.|\bs3\b|aws-actions|wrangler/i);
  // Secrets are read from the vault by name; none is spelled out.
  assert.doesNotMatch(code, /secrets\.(?!GITHUB_TOKEN)/);
});
