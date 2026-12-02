import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

// Guardrail: every internal link in the English snapshot documents (pages, sports, solutions,
// resources, legal, the resource library, the navigation and the site settings) goes to a route the
// site serves. A link is a string value that starts with `/`, found under a link field (`href`,
// `url`, `to`, `link`, any `...Href`, the navigation `fan` list) or as a document's own `path`.
// A route counts when it is a prerendered English route (scripts/route-urls.baseline.txt), the
// source of a redirect in next.config.mjs, a file, route handler or page in the code, a dynamic family (`/pay/<token>` and the like), or is
// on the allow list below with its reason. The allow list must not carry a route that now exists.
// No browser, no network.

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { LOCAL_LIBRARY } = await import(`${C}/library/index.ts`);

const configSource = readFileSync(join(WEB, "next.config.mjs"), "utf8");
const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
const redirects = await config.redirects();

const PREFIXES = [
  ...configSource.match(/const PREFIXES = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g),
].map((m) => m[1]);
const PREFIX_RE = new RegExp(`^/(${PREFIXES.join("|")})(?=/|$)`);

const baseline = new Set(
  readFileSync(join(WEB, "scripts", "route-urls.baseline.txt"), "utf8")
    .trim()
    .split("\n"),
);

/** Routes that exist as a family of addresses made at run time (a token, a number, an id). */
const DYNAMIC_FAMILIES = ["/pay/", "/check/", "/c/", "/join/", "/documents/sign/", "/s/", "/api/"];

/**
 * Links to pages that are not built yet. Each entry has its reason; an entry whose route now exists
 * (baseline or redirect) fails the test, so the list only ever shrinks.
 */
const ALLOWED = new Map([]);

const stripLocale = (path) => path.replace(PREFIX_RE, "") || "/";
const isPattern = (url) => url.includes(":");
const redirectSources = new Set(
  redirects.filter((r) => !isPattern(r.source)).map((r) => stripLocale(r.source)),
);
// A wildcard redirect `/some/path/:path*` serves everything below `/some/path`. Host redirects and
// the regex-guarded image rules are not routes of the site and are left out.
const redirectPatterns = redirects
  .filter((r) => !r.has && /^\/[a-z0-9/-]+\/:path\*$/.test(r.source))
  .map((r) => stripLocale(r.source).replace(/\/:path\*$/, ""));

const LINK_FIELD = /^(href|url|to|link|[a-z]+Href|fan)$/;

/** Every internal link of the English documents: { route, hash, where }. */
function collect() {
  const found = [];
  const add = (value, where) => {
    if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return;
    const m = value.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
    found.push({ route: m[1] || "/", hash: m[3] ?? "", raw: value, where });
  };
  const walk = (value, field, where) => {
    if (typeof value === "string") {
      if (LINK_FIELD.test(field)) add(value, where);
      return;
    }
    if (Array.isArray(value)) {
      for (const [i, v] of value.entries()) walk(v, field, `${where}[${i}]`);
      return;
    }
    if (value && typeof value === "object")
      for (const [k, v] of Object.entries(value)) walk(v, k, `${where}.${k}`);
  };
  const doc = (d, label) => {
    add(d.path, `${label}.path`);
    walk(d, "", label);
  };
  for (const docs of Object.values(LOCAL_DOCS))
    for (const d of docs) doc(d, `${d._type}-${d.slug}`);
  for (const byLocale of Object.values(LOCAL_LIBRARY))
    for (const d of byLocale.en) doc(d, `${d._type ?? "library"}-${d.slug}`);
  walk(LOCAL_NAVIGATION, "", "navigation");
  walk(LOCAL_SITE_SETTINGS, "", "siteSettings");
  return found;
}

// A file of `public/` (the press kit zips), a route handler (`/.well-known/security.txt`) or a page
// that is rendered per request and so is not in the prerendered baseline (`/check`), also inside a
// route group (`app/[locale]/(apps-store)/store`: a group's name is not part of the address).
const ROUTE_GROUPS = readdirSync(join(WEB, "src", "app", "[locale]")).filter((d) =>
  /^\(.+\)$/.test(d),
);
const inCode = (route) =>
  (existsSync(join(WEB, "public", route)) && statSync(join(WEB, "public", route)).isFile()) ||
  existsSync(join(WEB, "src", "app", route, "route.ts")) ||
  ["", ...ROUTE_GROUPS].some((g) =>
    existsSync(join(WEB, "src", "app", "[locale]", g, route, "page.tsx")),
  );

const served = (route) =>
  baseline.has(route) ||
  inCode(route) ||
  redirectSources.has(route) ||
  redirectPatterns.some((p) => route === p || route.startsWith(`${p}/`)) ||
  DYNAMIC_FAMILIES.some((f) => route.startsWith(f));

const links = collect();

describe("internal links of the English documents", () => {
  it("walks enough links to mean something", () => {
    const hashes = links.filter((l) => l.hash);
    console.log(
      `internal links checked: ${links.length}, with a hash: ${hashes.length} (${new Set(hashes.map((l) => l.raw)).size} distinct)`,
    );
    assert.ok(links.length > 200, `only ${links.length} internal links found`);
  });

  it("no link already carries a language prefix", () => {
    const bad = links.filter((l) => PREFIX_RE.test(l.route));
    assert.deepEqual(
      bad.map((l) => `${l.where}: ${l.raw}`),
      [],
      "links are written without a language prefix; the site adds it",
    );
  });

  it("every link goes to a route the site serves or an allow-listed one", () => {
    const broken = links
      .filter((l) => !served(l.route) && !ALLOWED.has(l.route))
      .map((l) => `${l.where}: ${l.raw}`);
    assert.deepEqual(broken, [], `${broken.length} links go nowhere:\n  ${broken.join("\n  ")}`);
  });

  it("every allow-listed route is still needed, and still linked", () => {
    for (const [route, reason] of ALLOWED) {
      assert.ok(reason.length > 0, `${route}: a reason is required`);
      assert.ok(!served(route), `${route} is now served: remove it from the allow list`);
      assert.ok(
        links.some((l) => l.route === route),
        `${route} is no longer linked: remove it from the allow list`,
      );
    }
  });

  it("hash anchors are well formed", () => {
    const bad = links.filter((l) => l.hash && !/^#[A-Za-z][\w:.-]*$/.test(l.hash));
    assert.deepEqual(
      bad.map((l) => `${l.where}: ${l.raw}`),
      [],
    );
  });
});
