import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Guards the redirect list of next.config.mjs (the Operations to Workforce add-on, the withdrawn
// Intercom integration page, the moved and withdrawn pages): no entry points at itself, none
// chains into another or loops, every internal destination is a page the site serves, an entry
// declared for the languages exists for every language prefix, and a removed address is never a
// destination. Imports the config and reads route-urls.baseline.txt: no browser, no network.

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const configSource = readFileSync(join(WEB, "next.config.mjs"), "utf8");
const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
const redirects = await config.redirects();

// The language prefixes the config declares (English is unprefixed).
const PREFIXES = [
  ...configSource.match(/const PREFIXES = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g),
].map((m) => m[1]);
const ROOTS = ["", ...PREFIXES.map((p) => `/${p}`)];
const PREFIX_RE = new RegExp(`^/(${PREFIXES.join("|")})(?=/|$)`);

const baseline = new Set(
  readFileSync(join(WEB, "scripts", "route-urls.baseline.txt"), "utf8")
    .trim()
    .split("\n"),
);

const isExternal = (url) => /^https?:\/\//.test(url);
const isPattern = (url) => url.includes(":");
// A destination as a page address: no `#fragment`, no `?query`.
const pagePath = (url) => url.replace(/[#?].*$/, "");
const stripLocale = (path) => path.replace(PREFIX_RE, "") || "/";

const statics = redirects.filter((r) => !isPattern(r.source));
const staticSources = new Set(statics.map((r) => r.source));

// Destinations that are not in the baseline today: the on-demand languages' Twitter card redirects
// to `/twitter-image`, a route the app does not have (only `opengraph-image` exists). Harmless
// (no page asks for it), listed here so a new gap is not hidden; remove the entry when the redirect
// or the route is fixed.
const KNOWN_GAPS = new Set(["/twitter-image"]);

// Addresses that no longer exist as pages (their redirect entries are asserted below).
const REMOVED = ["/integrations/intercom", "/pricing/add-ons/operations"];

describe("next.config.mjs redirects", () => {
  it("the config is read, with the 15 language roots and the entries of this branch", () => {
    assert.equal(ROOTS.length, 15, `read ${ROOTS.length} language roots`);
    assert.ok(statics.length > 100, `read ${statics.length} static redirects`);
    for (const [from, to] of [
      ["/pricing/add-ons/operations", "/pricing/add-ons/workforce"],
      ["/integrations/intercom", "/integrations"],
    ])
      for (const l of ROOTS)
        assert.ok(
          redirects.some(
            (r) => r.source === `${l}${from}` && r.destination === `${l}${to}` && r.permanent,
          ),
          `missing permanent redirect ${l}${from} -> ${l}${to}`,
        );
  });

  it("the Intercom integration page redirects to /integrations for every language of lib/i18n/locale.ts", () => {
    const localeSource = readFileSync(join(WEB, "lib", "i18n", "locale.ts"), "utf8");
    const LOCALES = [
      ...localeSource
        .match(/export const LOCALES = \[([\s\S]*?)\] as const;/)[1]
        .matchAll(/"([^"]+)"/g),
    ].map((m) => m[1]);
    assert.equal(LOCALES.length, 15);
    // English is unprefixed, every other language sits under its own prefix.
    const root = (l) => (l === "en" ? "" : `/${l}`);
    for (const l of LOCALES) {
      const hit = redirects.filter((r) => r.source === `${root(l)}/integrations/intercom`);
      assert.equal(hit.length, 1, `${root(l)}/integrations/intercom: ${hit.length} redirects`);
      assert.equal(hit[0].destination, `${root(l)}/integrations`);
      assert.equal(hit[0].permanent, true);
    }
  });

  it("no redirect sends an address to itself", () => {
    const same = redirects.filter((r) => r.source === r.destination).map((r) => r.source);
    assert.deepEqual(same, []);
  });

  it("no chain and no loop: a destination is never itself a redirect source", () => {
    const chained = statics
      .filter((r) => !isExternal(r.destination) && !isPattern(r.destination))
      .filter((r) => staticSources.has(pagePath(r.destination)))
      .map((r) => `${r.source} -> ${r.destination}`);
    assert.deepEqual(chained, []);
  });

  it("every destination is an external URL, a dynamic route or a page of the route baseline", () => {
    const unknown = redirects
      .filter((r) => !isExternal(r.destination) && !isPattern(r.destination))
      .map((r) => pagePath(r.destination))
      // The baseline lists English, Arabic and Russian; the other languages are rendered on demand
      // from the English page.
      .filter((path) => !KNOWN_GAPS.has(path))
      .filter((path) => !baseline.has(path) && !baseline.has(stripLocale(path)));
    assert.deepEqual([...new Set(unknown)], []);
  });

  it("an entry declared for the languages exists for every language prefix, pointing inside its language", () => {
    const groups = new Map();
    for (const r of redirects) {
      if (!r.source.startsWith("/")) continue;
      const m = r.source.match(PREFIX_RE);
      const base = m ? r.source.slice(m[0].length) : r.source;
      if (base.startsWith("/:")) continue; // the host and image redirects are not per language
      groups.set(base, [...(groups.get(base) ?? []), { root: m ? m[0] : "", r }]);
    }
    const prefixed = [...groups].filter(([, list]) => list.some((e) => e.root !== ""));
    assert.ok(prefixed.length > 10, `read ${prefixed.length} per-language entries`);
    const problems = [];
    for (const [base, list] of prefixed) {
      const roots = list.map((e) => e.root).sort();
      const missing = ROOTS.filter((l) => !roots.includes(l));
      if (missing.length > 0 || roots.length !== ROOTS.length)
        problems.push(`${base}: missing ${missing.join(", ") || "none"}, found ${roots.length}`);
      for (const { root, r } of list)
        if (!isExternal(r.destination) && !r.destination.startsWith(`${root}/`))
          // The sign-up entry may leave the site (console) but never changes language inside it.
          problems.push(`${r.source} leaves its language: ${r.destination}`);
    }
    assert.deepEqual(problems, []);
  });

  it("no destination is a removed address, and a removed address is not a served page", () => {
    for (const r of redirects)
      assert.ok(
        !REMOVED.some(
          (gone) =>
            pagePath(r.destination) === stripLocale(gone) || pagePath(r.destination).endsWith(gone),
        ),
        `${r.source} points at the removed address ${r.destination}`,
      );
    for (const gone of REMOVED) {
      assert.ok(!baseline.has(gone), `${gone} is still in the route baseline`);
      assert.ok(staticSources.has(gone), `${gone} has no redirect`);
    }
  });
});
