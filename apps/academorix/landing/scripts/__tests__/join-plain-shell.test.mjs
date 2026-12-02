/**
 * Owner item 22 (WEB-T38, on hold until the owner's yes): the token pages (join and document signing,
 * the magic link, the share page) are drawn in the plain public shell like pay: the logo, the language
 * menu and the footer only, the announcement bar, the header menus, the phone menu and the help chat out
 * of the way. The page says so with the `PlainShell` marker (src/components/land/shell/plain-shell.tsx).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");

test("the token pages are drawn in the plain public shell, like pay (owner item 22)", () => {
  for (const f of [
    ["src", "components", "join", "join-route.tsx"],
    ["src", "components", "auth", "magic-link-route.tsx"],
    ["src", "components", "share", "share-route.tsx"],
    ["src", "components", "pay", "pay-route.tsx"],
  ]) {
    const src = read(...f);
    assert.match(
      src,
      /import \{ PlainShell \} from "@\/src\/components\/land\/shell\/plain-shell";/,
      f.join("/"),
    );
    assert.match(src, /<PlainShell( bare)? \/>/, `${f.join("/")} renders the marker`);
    // The token pages drop the footer too; pay keeps it (a payer wants the legal links).
    if (!f.includes("pay")) assert.match(src, /<PlainShell bare \/>/, `${f.join("/")} is bare`);
  }
});

// Owner follow-up on ACA-1945 (points 3 and 6): a token page is plain (no analytics, no help chat) and a
// plain GET never consumes the token.
const T = await import("../../src/functions/recognition/token-pages.function.ts");
const M = await import("../../src/functions/recognition/private-path.function.ts");

test("the token pages are found by address, with or without a language prefix, query or hash", () => {
  for (const p of [
    "/join/ten_1.abc",
    "/ar/join/x?ref=ABC",
    "/documents/sign/doc_1",
    "/ru/documents/sign/doc_1#top",
    "/auth/magic?token=abcdefgh",
    "/en/auth/magic",
    "/s/abcdef",
    "/ar/s/abcdef/",
    "/delete-account/Xk3_aB9-LmN0pQ",
    "/ar/delete-account/Xk3_aB9-LmN0pQ/?x=1#top",
  ])
    assert.equal(T.isTokenPage(p), true, p);
  for (const p of [
    "/",
    "/pricing",
    "/sports/football",
    "/pay/inv_1",
    "/s",
    "/join",
    "/product/s/x",
    "/delete-account",
    "/legal/delete-account",
    "/ar/legal/delete-account",
    null,
  ])
    assert.equal(T.isTokenPage(p), false, String(p));
});

test("a token never reaches analytics or an error report: the address is masked to its route", () => {
  assert.equal(M.maskPrivatePath("/join/ten_1.abc"), "/join/:token");
  assert.equal(M.maskPrivatePath("/ar/s/abcdef"), "/ar/s/:token");
  assert.equal(M.maskPrivatePath("/documents/sign/doc_9"), "/documents/sign/:id");
  assert.equal(M.maskPrivatePath("/check/AX-1"), "/check/:number");
  assert.equal(M.maskPrivatePath("/c/tok"), "/c/:token");
  assert.equal(M.maskPrivatePath("/delete-account/Xk3_aB9"), "/delete-account/:token");
  assert.equal(M.maskPrivatePath("/ru/delete-account/Xk3_aB9?x=1#y"), "/ru/delete-account/:token");
  assert.equal(M.maskPrivatePath("/legal/delete-account"), "/legal/delete-account");
  assert.equal(M.maskPrivatePath("/pricing"), "/pricing");
});

test("the analytics provider and the help chat are not mounted on a token page", () => {
  assert.match(
    read("src", "components", "analytics", "analytics.tsx"),
    /if \(isTokenPage\(path\)\) return children;/,
  );
  assert.match(
    read("src", "components", "land", "help-chat", "index.tsx"),
    /isTokenPage\(usePathname\(\)\) \? null/,
  );
});

test("a plain GET never consumes a token: the pages never call an API with it", () => {
  for (const f of [
    ["src", "components", "join", "join-route.tsx"],
    ["src", "components", "auth", "magic-link-route.tsx"],
  ]) {
    const src = read(...f);
    assert.doesNotMatch(
      src,
      /\bfetch\s*\(|resolveShare\(|redeem\(|consume\(|verifyToken\(/,
      f.join("/"),
    );
  }
  // The share page only READS a public snapshot. Since ACA-2952 (trace leak f2) the token travels in the
  // BODY of `POST /public/shares/view` (Encore records every request path, so it may not be in the
  // path): a POST that reads, never a write. So the one request is that view endpoint, the token is
  // in the body and not in the address, and there is no PUT, PATCH, DELETE or consume call.
  const resolveSrc = read("src", "functions", "share", "resolve.function.ts");
  assert.doesNotMatch(resolveSrc, /method:\s*["'](PUT|PATCH|DELETE)/i);
  assert.doesNotMatch(
    resolveSrc,
    /\b(redeem|consume|verifyToken)\s*\(|\/(redeem|consume|accept|revoke)\b/i,
  );
  const methods = [...resolveSrc.matchAll(/method:\s*["'](\w+)["']/g)].map((m) =>
    m[1].toUpperCase(),
  );
  assert.deepEqual(methods, ["POST"], "the share resolver makes one POST, the snapshot read");
  assert.match(
    resolveSrc,
    /fetch\(`\$\{origin\}\/public\/shares\/view`/,
    "the read-only view endpoint",
  );
  assert.match(resolveSrc, /body:\s*JSON\.stringify\(\{ token \}\)/, "the token is in the body");
  assert.doesNotMatch(resolveSrc, /fetch\(`[^`]*token/, "the token is never part of an address");
});

test("the token addresses are noindex and send no Referer, from the server too", () => {
  const cfg = read("next.config.mjs");
  for (const p of [
    "/join/:token",
    "/documents/sign/:id",
    "/delete-account/:token",
    "/auth/magic",
    "/s/:token",
  ])
    assert.ok(cfg.includes(p), p);
  assert.match(cfg, /Referrer-Policy/);
});

test("the app button follows the link only when pressed, clears the token from the address bar and says it is opening", () => {
  const src = read("src", "components", "land", "sections", "flows", "open-in-app.tsx");
  assert.match(src, /history\.replaceState/);
  // The router keeps the token page: its entry state is handed back, never a fresh one.
  assert.match(src, /history\.replaceState\(window\.history\.state,/);
  assert.doesNotMatch(src, /history\.replaceState\(null/);
  assert.match(src, /setState\("opening"\)/);
  assert.match(src, /aria-live="polite"/);
  assert.doesNotMatch(
    src,
    /location\.(href|assign|replace)\s*=|window\.open|useEffect\(\(\) => \{\s*window\.location/,
  );
});
