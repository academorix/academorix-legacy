/**
 * 3D.13: `/download`'s desktop installers (src/functions/marketing/desktop-release.function.ts): reading the
 * release manifest on our download host, and which stable address each button opens.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { parseRelease, primaryInstallers } =
  await import("../../src/functions/marketing/desktop-release.function.ts");
const { DESKTOP_DOWNLOADS, DOWNLOADS_URL } =
  await import("../../src/functions/marketing/site.function.ts");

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

const { parseReleaseExtras, installerSize } =
  await import("../../src/functions/marketing/desktop-release.function.ts");

const manifestWith = (os, url, name = "Academorix_1.2.0_installer") => ({
  version: "1.2.0",
  installers: [{ os, name, url, sha256: HEX }],
});

test("parseRelease drops an installer on a foreign host, for every platform entry", () => {
  const trusted = parseRelease(manifestWith("macos", `${DOWNLOADS_URL}/releases/1.2.0/ok.dmg`));
  // The positive case must return the installer, or the rejections below prove nothing.
  assert.equal(trusted?.installers.length, 1);
  assert.equal(trusted?.installers[0].url, `${DOWNLOADS_URL}/releases/1.2.0/ok.dmg`);

  for (const os of ["macos", "windows", "linux"]) {
    assert.equal(
      parseRelease(manifestWith(os, `${DOWNLOADS_URL}/releases/1.2.0/ok`))?.installers[0].os,
      os,
    );
    assert.equal(
      parseRelease(manifestWith(os, "https://evil.example/releases/1.2.0/x")),
      undefined,
    );
  }

  // A mixed manifest keeps only the trusted entry of each platform.
  const mixed = parseRelease({
    version: "1.2.0",
    installers: [
      { os: "macos", name: "bad.dmg", url: "https://evil.example/bad.dmg" },
      { os: "macos", name: "good.dmg", url: `${DOWNLOADS_URL}/good.dmg` },
      { os: "windows", name: "bad.exe", url: "https://evil.example/bad-setup.exe" },
      { os: "windows", name: "good.exe", url: `${DOWNLOADS_URL}/good-setup.exe` },
      { os: "linux", name: "bad.deb", url: "https://evil.example/bad.deb" },
    ],
  });
  assert.deepEqual(
    mixed?.installers.map((i) => i.name),
    ["good.dmg", "good.exe"],
  );
});

test("parseRelease rejects look-alike hosts, userinfo tricks and other schemes", () => {
  const host = new URL(DOWNLOADS_URL).host;
  const tricks = [
    `https://${host}.evil.com/x.dmg`,
    `https://${host}evil.com/x.dmg`,
    `https://evil.com/${host}/x.dmg`,
    `https://evil.com/?u=${DOWNLOADS_URL}/x.dmg`,
    `https://${host}@evil.com/x.dmg`,
    `https://${host}:pw@evil.com/x.dmg`,
    `https://evil.com@${host}/x.dmg`,
    `https://${host}:8443/x.dmg`,
    `http://${host}/x.dmg`,
    `javascript:alert(1)//${DOWNLOADS_URL}/x.dmg`,
    `javascript:alert(1)`,
    `data:text/html,${DOWNLOADS_URL}/`,
    `//${host}/x.dmg`,
    ` ${DOWNLOADS_URL}/x.dmg`,
    `${DOWNLOADS_URL}`,
    `/mac/Academorix.dmg`,
    "",
  ];
  // The control: the same shape on the trusted host is kept.
  assert.equal(parseRelease(manifestWith("macos", `${DOWNLOADS_URL}/x.dmg`))?.installers.length, 1);
  for (const url of tricks)
    for (const os of ["macos", "windows", "linux"])
      assert.equal(parseRelease(manifestWith(os, url)), undefined, `${os}: ${url}`);

  // A custom trusted host is held to the same rule.
  const other = "https://cdn.example";
  assert.equal(parseRelease(manifestWith("macos", `${other}/x.dmg`), other)?.installers.length, 1);
  assert.equal(parseRelease(manifestWith("macos", `${other}.evil.com/x.dmg`), other), undefined);
  assert.equal(parseRelease(manifestWith("macos", `${other}@evil.com/x.dmg`), other), undefined);
  assert.equal(parseRelease(manifestWith("macos", `${DOWNLOADS_URL}/x.dmg`), other), undefined);
});

test("parseReleaseExtras keeps a real date and positive numeric sizes, and nothing else", () => {
  const out = parseReleaseExtras({
    version: "1.2.0",
    publishedAt: "2026-11-10T09:30:00Z",
    installers: [
      { name: "a.dmg", size: 123456789, url: "https://evil.example/a.dmg", sha256: "x" },
      { name: "b.exe", size: 2048 },
    ],
  });
  assert.equal(out.publishedAt, "2026-11-10T09:30:00Z");
  assert.deepEqual(out.sizes, { "a.dmg": 123456789, "b.exe": 2048 });
  // Only these two keys come out: no url, version or checksum is taken from the manifest.
  assert.deepEqual(Object.keys(out).sort(), ["publishedAt", "sizes"]);
  assert.ok(!JSON.stringify(out).includes("evil.example"));
});

test("parseReleaseExtras ignores a bad size and a malformed date", () => {
  const bad = ["1024", "", "big", 0, -1, -0.5, Number.NaN, null, undefined, {}, [], true];
  const out = parseReleaseExtras({
    publishedAt: "not a date",
    installers: [
      { name: "ok.dmg", size: 10 },
      ...bad.map((size, i) => ({ name: `bad-${i}.dmg`, size })),
      { name: 5, size: 10 },
      { size: 10 },
      null,
      "x",
    ],
  });
  assert.deepEqual(out.sizes, { "ok.dmg": 10 });
  assert.equal(out.publishedAt, undefined);

  for (const publishedAt of ["", "yesterday", "2026-13-45", 1763000000000, null, {}, []])
    assert.equal(parseReleaseExtras({ publishedAt, installers: [] }).publishedAt, undefined);
  assert.equal(
    parseReleaseExtras({ publishedAt: "2026-11-10", installers: [] }).publishedAt,
    "2026-11-10",
  );
});

test("parseReleaseExtras answers empty for a missing or malformed manifest, and a url field changes nothing", () => {
  for (const bad of [null, undefined, "x", 3, [], {}, { installers: "nope" }]) {
    const empty = parseReleaseExtras(bad);
    assert.equal(empty.publishedAt, undefined);
    assert.deepEqual(empty.sizes, {});
  }
  const out = parseReleaseExtras({
    url: "https://evil.example/",
    publishedAt: "2026-11-10",
    installers: [{ name: "a.dmg", size: 5, url: "https://evil.example/a.dmg" }],
  });
  assert.deepEqual(out, { publishedAt: "2026-11-10", sizes: { "a.dmg": 5 } });
});

test("installerSize reads own keys only: a file named like an Object method has no size", () => {
  const { sizes } = parseReleaseExtras({
    installers: [
      { name: "Academorix.dmg", size: 98_400_000 },
      { name: "constructor", size: 5 },
    ],
  });
  assert.equal(installerSize(sizes, "Academorix.dmg"), 98_400_000);
  // An own key with that name is a real size; an absent one is not an inherited function.
  assert.equal(installerSize(sizes, "constructor"), 5);
  for (const name of ["toString", "valueOf", "hasOwnProperty", "__proto__", "isPrototypeOf"]) {
    assert.equal(installerSize(sizes, name), undefined, name);
    assert.equal(typeof sizes[name] === "number", false, `${name} is not a size`);
  }
  assert.equal(installerSize(undefined, "a.dmg"), undefined);
  // A hostile manifest naming a file `toString` or `__proto__` keeps the others and throws nothing.
  const hostile = parseReleaseExtras({
    installers: [
      { name: "__proto__", size: 7 },
      { name: "toString", size: 8 },
      { name: "ok.dmg", size: 9 },
    ],
  });
  assert.equal(installerSize(hostile.sizes, "ok.dmg"), 9);
  assert.equal(installerSize(hostile.sizes, "valueOf"), undefined);
});
