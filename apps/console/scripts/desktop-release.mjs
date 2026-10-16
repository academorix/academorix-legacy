#!/usr/bin/env node
/*
 * Backlog 3D.12: what the desktop release workflow (`.github/workflows/desktop-release.yml`)
 * decides, kept here so it is unit-tested instead of living in YAML.
 *
 *   resolve   channel + git ref + `package.json` version  →  version, tag, prerelease, updater URL
 *   stamp     writes the resolved version into src-tauri/tauri.conf.json (a CI-only edit)
 *   verify    checks the published `latest.json` before a release is promoted
 *   downloads builds `downloads.json` (every installer with its SHA-256) for the landing's /download
 *
 * The desktop version IS the console version (`apps/console/package.json`, bumped by changesets):
 *
 *   production   `<console version>`            tag `desktop-v<version>`    updater: releases/latest
 *   staging      `<console version>-<run no>`   tag `desktop-staging`       updater: that rolling release
 *
 * The staging pre-release identifier is numeric on purpose: the Windows MSI (WiX) rejects a
 * non-numeric one (`1.2.0-staging.7`) and caps it at 65535.
 *
 * No secret passes through here. The updater signing key and the OS signing certificates are
 * Infisical `/ci` secrets read by the workflow by name.
 */
import { createHash } from "node:crypto";
import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The GitHub repository that hosts the releases (the only release host: R2 / S3 are not allowed). */
export const RELEASE_REPO = "figentra/academorix";

export const CHANNELS = ["staging", "production"];

/** The rolling pre-release the staging channel lives in; recreated by every staging run. */
export const STAGING_TAG = "desktop-staging";

const PRODUCTION_TAG_PREFIX = "desktop-v";
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** WiX (MSI) limit for a numeric pre-release identifier. */
const MSI_PRERELEASE_MAX = 65535;

/** The `latest.json` URL a build of this channel polls. */
export function updaterEndpoint(channel) {
  assertChannel(channel);
  return channel === "production"
    ? `https://github.com/${RELEASE_REPO}/releases/latest/download/latest.json`
    : `https://github.com/${RELEASE_REPO}/releases/download/${STAGING_TAG}/latest.json`;
}

function assertChannel(channel) {
  if (!CHANNELS.includes(channel))
    throw new Error(`channel must be one of ${CHANNELS.join(" | ")}, got "${channel}"`);
}

/**
 * @param {{ channel: string, refType?: string, refName?: string, baseVersion: string, runNumber?: string | number }} input
 * @returns {{ channel: string, version: string, tag: string, prerelease: boolean, endpoint: string }}
 */
export function resolveRelease({ channel, refType, refName, baseVersion, runNumber }) {
  assertChannel(channel);
  if (!SEMVER.test(baseVersion))
    throw new Error(
      `the console version "${baseVersion}" must be a plain x.y.z (changesets bumps it; no pre-release suffix)`,
    );

  if (channel === "production") {
    const tag = `${PRODUCTION_TAG_PREFIX}${baseVersion}`;
    if (refType === "tag" && refName !== tag)
      throw new Error(
        `tag ${refName} does not match the console version ${baseVersion}; expected ${tag}`,
      );
    return {
      channel,
      version: baseVersion,
      tag,
      prerelease: false,
      endpoint: updaterEndpoint(channel),
    };
  }

  const run = Number(runNumber);
  if (!Number.isInteger(run) || run < 1 || run > MSI_PRERELEASE_MAX)
    throw new Error(
      `run number "${runNumber}" is not usable as a staging build number (1..${MSI_PRERELEASE_MAX})`,
    );
  return {
    channel,
    version: `${baseVersion}-${run}`,
    tag: STAGING_TAG,
    prerelease: true,
    endpoint: updaterEndpoint(channel),
  };
}

/** The tauri.conf.json text with `version` replaced; every other key and its order is untouched. */
export function stampVersion(confText, version) {
  const conf = JSON.parse(confText);
  conf.version = version;
  return `${JSON.stringify(conf, null, 2)}\n`;
}

/** The platform keys the updater manifest must carry before a release is published. */
export const REQUIRED_PLATFORMS = [
  "darwin-aarch64",
  "darwin-x86_64",
  "linux-x86_64",
  "windows-x86_64",
];

/**
 * Problems with a `latest.json` (empty = publishable): the version is the one being released, every
 * desktop platform is present with a signature, and every download comes from this release.
 */
export function verifyManifest(manifest, { version, tag }) {
  const problems = [];
  if (manifest?.version !== version)
    problems.push(`manifest version ${manifest?.version} is not ${version}`);
  const platforms = manifest?.platforms ?? {};
  const base = `https://github.com/${RELEASE_REPO}/releases/download/${tag}/`;
  for (const key of REQUIRED_PLATFORMS) {
    const entry = platforms[key];
    if (!entry) problems.push(`platform ${key} is missing (a matrix leg did not upload)`);
    else {
      if (!entry.signature) problems.push(`platform ${key} has no signature`);
      if (typeof entry.url !== "string" || !entry.url.startsWith(base))
        problems.push(`platform ${key} does not download from ${base}`);
    }
  }
  return problems;
}

/** The installers the landing lists (backlog 3D.13), by file name: which OS and what to call it. */
const INSTALLERS = [
  [/\.dmg$/, "macos", "Apple silicon + Intel (.dmg)"],
  [/\.msi$/, "windows", "x64 (.msi)"],
  [/-setup\.exe$/, "windows", "x64 (.exe)"],
  [/\.AppImage$/, "linux", "x64 (.AppImage)"],
  [/\.deb$/, "linux", "x64 (.deb)"],
];

/**
 * The download list the landing reads: every installer on the release with its SHA-256. `entries`
 * are `{ name, sha256, bytes }` for the files found on the release; `signatures` is the set of file
 * names that also have a detached `<name>.asc` (Linux files, when the GPG key exists). Files that are
 * not installers (`latest.json`, updater bundles, signatures) are not listed.
 */
export function buildDownloads({ version, tag, entries, signatures = new Set() }) {
  const base = `https://github.com/${RELEASE_REPO}/releases/download/${encodeURIComponent(tag)}`;
  const files = [];
  for (const e of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    const kind = INSTALLERS.find(([re]) => re.test(e.name));
    if (!kind) continue;
    files.push({
      os: kind[1],
      kind: kind[2],
      url: `${base}/${encodeURIComponent(e.name)}`,
      sha256: e.sha256,
      bytes: e.bytes,
      ...(signatures.has(e.name) ? { signature: `${base}/${encodeURIComponent(e.name)}.asc` } : {}),
    });
  }
  if (!files.length) throw new Error("no installers found on the release");
  return { version, files };
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const confPath = resolve(root, "src-tauri/tauri.conf.json");

function main(argv, env) {
  const [command, arg] = argv;
  if (command === "resolve") {
    const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
    const resolved = resolveRelease({
      channel: env.CHANNEL,
      refType: env.GITHUB_REF_TYPE,
      refName: env.GITHUB_REF_NAME,
      baseVersion: version,
      runNumber: env.GITHUB_RUN_NUMBER,
    });
    const lines = Object.entries(resolved).map(([k, v]) => `${k}=${v}`);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
    console.log(lines.join("\n"));
    return;
  }
  if (command === "stamp") {
    if (!arg) throw new Error("usage: desktop-release.mjs stamp <version>");
    writeFileSync(confPath, stampVersion(readFileSync(confPath, "utf8"), arg));
    console.log(`tauri.conf.json version = ${arg}`);
    return;
  }
  if (command === "verify") {
    const [, file, version, tag] = argv;
    if (!file || !version || !tag)
      throw new Error("usage: desktop-release.mjs verify <latest.json> <version> <tag>");
    const problems = verifyManifest(JSON.parse(readFileSync(file, "utf8")), { version, tag });
    if (problems.length) throw new Error(`latest.json is not publishable: ${problems.join("; ")}`);
    console.log(`latest.json ok: ${version}, ${REQUIRED_PLATFORMS.join(", ")}`);
    return;
  }
  if (command === "downloads") {
    const [, dir, version, tag] = argv;
    if (!dir || !version || !tag)
      throw new Error("usage: desktop-release.mjs downloads <dir> <version> <tag>");
    const names = readdirSync(dir);
    const entries = names
      .filter((n) => INSTALLERS.some(([re]) => re.test(n)))
      .map((name) => ({
        name,
        sha256: createHash("sha256")
          .update(readFileSync(resolve(dir, name)))
          .digest("hex"),
        bytes: statSync(resolve(dir, name)).size,
      }));
    const signatures = new Set(names.filter((n) => n.endsWith(".asc")).map((n) => n.slice(0, -4)));
    process.stdout.write(
      `${JSON.stringify(buildDownloads({ version, tag, entries, signatures }), null, 2)}\n`,
    );
    return;
  }
  throw new Error(
    "usage: desktop-release.mjs resolve | stamp <version> | verify <file> <version> <tag> | downloads <dir> <version> <tag>",
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2), process.env);
  } catch (e) {
    console.error(`::error::${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
