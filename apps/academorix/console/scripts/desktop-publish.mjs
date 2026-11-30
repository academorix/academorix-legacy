#!/usr/bin/env node
/*
 * Lays out a desktop release for our download host (the R2 bucket `academorix-downloads`,
 * served at https://downloads.academorix.com). Run by .github/workflows/desktop-release.yml after
 * every OS has built; it uploads nothing itself: it writes a folder the workflow then copies up
 * in three passes, so a half-finished upload never changes what people download.
 *
 *   node scripts/desktop-publish.mjs <artifacts dir> <out dir> <version> <production|staging>
 *
 *   <out>/1-versioned/   releases/<version>/<file>      every installer, updater bundle and .sig;
 *                                                       never overwritten, cached for a year
 *   <out>/2-stable/      mac/Academorix.dmg …           the addresses that never change (the
 *                                                       landing's buttons), short cache; Linux:
 *                                                       linux/Academorix.AppImage, linux/Academorix.deb,
 *                                                       each with its `.asc`, and the release key
 *   <out>/3-manifests/   updates/latest.json            the updater's feed (Tauri v2 format)
 *                        release.json                   what /download shows: version, files, SHA-256
 *                        SHA256SUMS.txt
 *
 * Staging has the same shape under `staging/`. The rules are pure functions, unit-tested in
 * scripts/__tests__/desktop-publish.test.mjs.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export const DOWNLOADS_URL = "https://downloads.academorix.com";

/**
 * The public half of the Linux release key (ACA-1225), written by the Linux build next to the
 * packages so anyone can check a package's detached `.asc` signature with `gpg --verify`.
 */
export const RELEASE_KEY_NAME = "Academorix-release-key.asc";

/** Where a channel lives on the host: production at the root, staging under `staging/`. */
export const channelPrefix = (channel) => {
  if (channel === "production") return "";
  if (channel === "staging") return "staging/";
  throw new Error(`unknown channel "${channel}" (production | staging)`);
};

/**
 * What a built file is, from its name (Tauri's own names; the product name comes first):
 *   …_universal.dmg / …_aarch64.dmg        the Mac disk image
 *   ….app.tar.gz                           the Mac updater bundle
 *   …_x64-setup.exe / …_arm64-setup.exe    the Windows setup program (also the updater's file)
 *   …_x64_en-US.msi / …_arm64_en-US.msi    the Windows MSI
 *   …_amd64.AppImage                       the Linux AppImage (also the updater's file)
 *   …_amd64.deb                            the Debian / Ubuntu package
 *   <any of them>.sig                      the updater signature of that file
 *   <a Linux package>.asc                  its detached GPG signature (LinuxReleaseGpgKey)
 *   Academorix-release-key.asc             the public key those `.asc` files verify against
 * Anything else (a stray log, latest.json from the action) is ignored: `null`.
 */
export function classify(name) {
  if (name === RELEASE_KEY_NAME)
    return {
      os: "linux",
      arch: "any",
      kind: "gpg-key",
      installer: false,
      stable: `linux/${RELEASE_KEY_NAME}`,
    };
  if (name.endsWith(".sig")) {
    const of = classify(name.slice(0, -4));
    return of ? { ...of, kind: "signature", of: of.kind, installer: false, stable: null } : null;
  }
  if (name.endsWith(".asc")) {
    const of = classify(name.slice(0, -4));
    return of?.installer && of.os === "linux"
      ? { ...of, kind: "gpg-signature", of: of.kind, installer: false, stable: `${of.stable}.asc` }
      : null;
  }
  const arm = /(^|[_.-])(arm64|aarch64)([_.-]|$)/i.test(name);
  if (name.endsWith(".dmg"))
    return {
      os: "macos",
      arch: "universal",
      kind: "dmg",
      installer: true,
      stable: "mac/Academorix.dmg",
    };
  if (name.endsWith(".app.tar.gz"))
    return { os: "macos", arch: "universal", kind: "mac-updater", installer: false, stable: null };
  if (name.endsWith("-setup.exe"))
    return {
      os: "windows",
      arch: arm ? "arm64" : "x64",
      kind: "setup",
      installer: true,
      stable: arm ? "windows/Academorix-arm64-setup.exe" : "windows/Academorix-setup.exe",
    };
  if (name.endsWith(".msi"))
    return {
      os: "windows",
      arch: arm ? "arm64" : "x64",
      kind: "msi",
      installer: true,
      stable: arm ? "windows/Academorix-arm64.msi" : "windows/Academorix.msi",
    };
  if (/\.appimage$/i.test(name))
    return {
      os: "linux",
      arch: "x64",
      kind: "appimage",
      installer: true,
      stable: "linux/Academorix.AppImage",
    };
  if (name.endsWith(".deb"))
    return {
      os: "linux",
      arch: "x64",
      kind: "deb",
      installer: true,
      stable: "linux/Academorix.deb",
    };
  return null;
}

/** The name a file is stored under: spaces become dots, so no address needs escaping. */
export const storedName = (name) => name.replace(/ /g, ".");

export const versionedKey = (channel, version, name) =>
  `${channelPrefix(channel)}releases/${version}/${storedName(name)}`;

const url = (key) => `${DOWNLOADS_URL}/${key}`;

/**
 * The updater's feed (https://v2.tauri.app/plugin/updater/#static-json-file). Each platform points
 * at the immutable, versioned file with its signature inline. The universal Mac bundle serves
 * both Mac architectures; Windows updates with the setup program; Linux with the AppImage, or with
 * the .deb for an app installed from it (the updater tries `<os>-<arch>-<bundle>` first).
 *
 * @param {{ name: string, signature?: string }[]} files  every built file, `.sig` text attached
 */
export function updaterManifest({ version, channel, publishedAt, notes, files }) {
  const platforms = {};
  const add = (keys, file) => {
    if (!file?.signature) return;
    for (const key of keys)
      platforms[key] = {
        signature: file.signature.trim(),
        url: url(versionedKey(channel, version, file.name)),
      };
  };
  const of = (kind, arch) =>
    files.find((f) => {
      const c = classify(f.name);
      return c?.kind === kind && (arch === undefined || c.arch === arch);
    });
  add(["darwin-aarch64", "darwin-x86_64"], of("mac-updater"));
  add(["windows-x86_64"], of("setup", "x64"));
  add(["windows-aarch64"], of("setup", "arm64"));
  add(["linux-x86_64", "linux-x86_64-appimage"], of("appimage", "x64"));
  add(["linux-x86_64-deb"], of("deb", "x64"));
  return { version, notes, pub_date: publishedAt, platforms };
}

/**
 * What the landing's /download reads (apps/academorix/landing/src/functions/marketing/desktop-release.function.ts): the version
 * and each installer at its versioned address with its SHA-256; a Linux package also names its
 * detached GPG signature (`gpgSignature`), and the release names the key that checks it.
 *
 * @param {{ name: string, sha256: string }[]} files
 */
export function releaseManifest({ version, channel, publishedAt, files }) {
  const order = ["macos", "windows", "linux"];
  const names = new Set(files.map((f) => f.name));
  const installers = files
    .map((f) => ({ f, c: classify(f.name) }))
    .filter(({ c }) => c?.installer)
    .map(({ f, c }) => ({
      os: c.os,
      arch: c.arch,
      name: storedName(f.name),
      url: url(versionedKey(channel, version, f.name)),
      sha256: f.sha256,
      ...(names.has(`${f.name}.asc`)
        ? { gpgSignature: url(versionedKey(channel, version, `${f.name}.asc`)) }
        : {}),
    }))
    // Code-unit order, not the machine's locale: the manifest is the same wherever it is built.
    .sort(
      (a, b) =>
        order.indexOf(a.os) - order.indexOf(b.os) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  const releaseKey = names.has(RELEASE_KEY_NAME)
    ? { releaseKey: url(`${channelPrefix(channel)}linux/${RELEASE_KEY_NAME}`) }
    : {};
  return { version, publishedAt, installers, ...releaseKey };
}

/** `sha256sum`-style lines for the installers, by stored name. */
export const sumsFile = (files) =>
  files
    .filter((f) => classify(f.name)?.installer)
    .map((f) => `${f.sha256}  ${storedName(f.name)}`)
    .sort()
    .join("\n") + "\n";

/**
 * A production release must carry the signed, notarised Mac image and its updater bundle; this
 * is the last check before anything is uploaded (the Mac job has already verified the signature
 * itself). Windows ships unsigned at launch (owner decision 2026-11-11), so it is only reported.
 * Linux is optional (it is built once the owner has placed LinuxReleaseGpgKey, ACA-1225), but a
 * production Linux package is never published without its detached GPG signature, the public key
 * beside it and a signed AppImage for the updater.
 * Returns the reasons the release cannot be published; empty = it can.
 */
export function releaseProblems({ channel, files }) {
  const kinds = new Map();
  for (const f of files) {
    const c = classify(f.name);
    if (c) kinds.set(`${c.kind}:${c.arch}`, f);
  }
  const problems = [];
  if (!kinds.has("dmg:universal")) problems.push("the Mac disk image is missing");
  if (!kinds.get("mac-updater:universal")?.signature)
    problems.push("the Mac updater bundle or its signature is missing");
  if (channel === "production" && !kinds.get("setup:x64")?.signature)
    problems.push("the Windows x64 setup program or its updater signature is missing");
  const linux = files.filter((f) => {
    const c = classify(f.name);
    return c?.installer && c.os === "linux";
  });
  if (channel === "production" && linux.length) {
    const names = new Set(files.map((f) => f.name));
    for (const f of linux)
      if (!names.has(`${f.name}.asc`))
        problems.push(`the Linux package ${f.name} has no detached GPG signature`);
    if (!names.has(RELEASE_KEY_NAME)) problems.push("the Linux release key is missing");
    if (!kinds.get("appimage:x64")?.signature)
      problems.push("the Linux AppImage or its updater signature is missing");
  }
  return problems;
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

function main([artifacts, out, version, channel]) {
  if (!artifacts || !out || !version || !channel)
    throw new Error("usage: desktop-publish.mjs <artifacts dir> <out dir> <version> <channel>");
  const prefix = channelPrefix(channel);
  const paths = walk(artifacts).filter((p) => classify(basename(p)));
  const signatures = new Map(
    paths
      .filter((p) => p.endsWith(".sig"))
      .map((p) => [basename(p).slice(0, -4), readFileSync(p, "utf8")]),
  );
  const files = paths
    .filter((p) => !p.endsWith(".sig"))
    .map((p) => ({
      path: p,
      name: basename(p),
      sha256: createHash("sha256").update(readFileSync(p)).digest("hex"),
      signature: signatures.get(basename(p)),
    }));
  const problems = releaseProblems({ channel, files });
  if (problems.length) {
    for (const p of problems) console.log(`::error::desktop release ${version}: ${p}`);
    process.exit(1);
  }
  const put = (pass, key, write) => {
    const to = join(out, pass, key);
    mkdirSync(dirname(to), { recursive: true });
    write(to);
  };
  for (const p of paths)
    put("1-versioned", versionedKey(channel, version, basename(p)), (to) => copyFileSync(p, to));
  for (const f of files) {
    const stable = classify(f.name)?.stable;
    if (stable) put("2-stable", `${prefix}${stable}`, (to) => copyFileSync(f.path, to));
  }
  const publishedAt = new Date().toISOString();
  const json = (value) => (to) => writeFileSync(to, `${JSON.stringify(value, null, 2)}\n`);
  put(
    "3-manifests",
    `${prefix}updates/latest.json`,
    json(
      updaterManifest({
        version,
        channel,
        publishedAt,
        notes: `Academorix ${version}`,
        files,
      }),
    ),
  );
  put(
    "3-manifests",
    `${prefix}release.json`,
    json(releaseManifest({ version, channel, publishedAt, files })),
  );
  put("3-manifests", `${prefix}SHA256SUMS.txt`, (to) => writeFileSync(to, sumsFile(files)));
  console.log(`desktop release ${version} (${channel}): ${files.length} files laid out in ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
