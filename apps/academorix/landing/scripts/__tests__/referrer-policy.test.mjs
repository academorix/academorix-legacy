import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Guards the response headers of next.config.mjs: every address that carries a credential (the
// pay link, join link, share link, document signing id, certificate number and QR token, and the
// magic link) sends `Referrer-Policy: no-referrer`, in English and in every language prefix, and
// no marketing page gets it by accident. Imports the config and matches the sources with the
// path matcher Next itself uses: no browser, no network, no build.

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const requireFromNext = createRequire(join(WEB, "node_modules", "next", "package.json"));
const { match } = requireFromNext("next/dist/compiled/path-to-regexp");

const configSource = readFileSync(join(WEB, "next.config.mjs"), "utf8");
const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
const rules = await config.headers();

const PREFIXES = [
  ...configSource.match(/const PREFIXES = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g),
].map((m) => m[1]);
const ROOTS = ["", ...PREFIXES.map((p) => `/${p}`)];

/** The header value a path receives for a key, or undefined when no rule matches it. */
const headerFor = (path, key) => {
  for (const rule of rules) {
    if (!match(rule.source)(path)) continue;
    const h = rule.headers.find((x) => x.key.toLowerCase() === key.toLowerCase());
    if (h) return h.value;
  }
  return undefined;
};

const CREDENTIAL_PATHS = [
  "/pay/tok_123",
  "/join/abc123",
  "/documents/sign/sig_1",
  "/delete-account/del-token",
  "/s/share-token",
  "/c/qr-token",
  "/check",
  "/check/ACM-2026-0001",
  "/auth/magic",
  // ACA-2952: the fragment forms' pages (the token never reaches the server; still no Referer).
  "/join",
  "/delete-account",
  // ACA-2952 u5: the pay link's and the live score's fragment forms, and the live score's older path.
  "/pay",
  "/live",
  "/live/live-token",
];

describe("referrer policy response headers", () => {
  it("covers every language prefix (15 languages with English)", () => {
    assert.equal(ROOTS.length, 15);
    assert.equal(PREFIXES.length, 14);
    const covered = new Set(
      rules
        .filter((r) => r.headers.some((h) => h.key === "Referrer-Policy"))
        .map((r) => {
          const m = /^\/([a-z]{2,3}(?:-[a-z]+)?)(?=\/)/.exec(r.source);
          return m && PREFIXES.includes(m[1]) ? `/${m[1]}` : "";
        }),
    );
    assert.equal(covered.size, ROOTS.length);
    for (const root of ROOTS) assert.ok(covered.has(root), `no rule for "${root || "English"}"`);
  });

  for (const path of CREDENTIAL_PATHS) {
    it(`${path} sends no-referrer in English and every language`, () => {
      for (const root of ROOTS) {
        assert.equal(
          headerFor(`${root}${path}`, "Referrer-Policy"),
          "no-referrer",
          `${root}${path} has no Referrer-Policy: no-referrer`,
        );
      }
    });
  }

  it("the certificate check stays uncached and unindexed", () => {
    for (const root of ROOTS) {
      for (const path of ["/check", "/check/N-1", "/c/tok"]) {
        assert.equal(headerFor(`${root}${path}`, "Cache-Control"), "private, no-store, max-age=0");
        assert.equal(headerFor(`${root}${path}`, "X-Robots-Tag"), "noindex, nofollow");
      }
    }
  });

  it("an older pay or live score link's one redirect is never cached (ACA-2952 v2)", () => {
    for (const root of ROOTS) {
      for (const path of ["/pay/tok_123", "/live/live-token", "/pay", "/live"]) {
        assert.equal(headerFor(`${root}${path}`, "Cache-Control"), "private, no-store, max-age=0");
        assert.equal(headerFor(`${root}${path}`, "X-Robots-Tag"), "noindex, nofollow");
      }
    }
  });

  it("marketing routes do not get the header by accident", () => {
    for (const root of ROOTS) {
      for (const path of ["", "/pricing", "/product", "/documents"]) {
        assert.equal(
          headerFor(`${root}${path}` || "/", "Referrer-Policy"),
          undefined,
          `${root}${path || "/"} must not carry Referrer-Policy`,
        );
      }
    }
  });
});
