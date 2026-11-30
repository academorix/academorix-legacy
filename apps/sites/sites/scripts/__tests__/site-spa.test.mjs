/**
 * Soft navigation on the public site (16 Nov 2026): a click between two pages of one academy site
 * swaps the page without a document load. Pins the one internal link component, where prefetch is
 * on, what the App Router's data answers carry at the edge (never shared across academies, the full
 * Vary, a miss that makes the client load the address), what the client effects do, and the lint.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  RSC_VARY,
  addVary,
  asRscAnswer,
  isPrefetchRequest,
  isRscRequest,
  withoutCredentials,
} from "../../src/functions/edge-request.function.ts";
import { violations } from "../check-owner-ui.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1");
const spa = (src, rel = "src/components/site/x.tsx") =>
  violations(rel, src).filter((v) => v.kind === "spa").length;

// --- the one internal link -----------------------------------------------------------------------------

test("SiteNavLink: next/link, prefetch off unless asked, plain in the preview, a widget and for hand-offs", () => {
  const nav = code(read("src", "components", "site", "nav-link.tsx"));
  assert.match(nav, /import Link from "next\/link"/);
  assert.match(nav, /prefetch = false/);
  // a plain anchor for: an explicit plain, the editor's preview, a widget frame, and any address that
  // is not a root-relative path (#fragment, mailto:, tel:, https://, a protocol-relative //)
  assert.match(nav, /plain \|\| ctx\?\.preview \|\| ctx\?\.embed \|\| !stays/);
  assert.match(nav, /\^\\\/\(\?!\\\/\)/);
  // the kit exports it (the brief's address) and SiteLink goes through it
  const kit = code(read("src", "components", "site", "kit.tsx"));
  assert.match(kit, /export \{ SiteNavLink \}/);
  assert.match(kit, /<SiteNavLink[\s\S]*?ctx=\{ctx\}[\s\S]*?prefetch=\{prefetch\}/);
});

test("prefetch: viewport prefetch on the header only (the main menu and the logo)", () => {
  const on = [];
  for (const dir of ["src/app", "src/components"])
    for (const f of walk(dir).filter((x) => x.endsWith(".tsx")))
      if (/\bprefetch\b/.test(code(read(f))) && !/nav-link|kit\.tsx/.test(f)) on.push(f);
  assert.deepEqual(on, [join("src", "components", "site", "frame.tsx")]);
  const frame = code(read("src", "components", "site", "frame.tsx"));
  // one switch (MENU_PREFETCH), used by the header's navigation (`st-nav`) and the header's logo
  // (not on the home page itself); never the phone menu, the footer or a card
  // (the header's name line, which hands it to the logo, the logo's link and the navigation)
  assert.equal(frame.match(/\bprefetch=\{/g).length, 4);
  assert.equal(frame.match(/MENU_PREFETCH/g).length, 3);
  // the logo sits in the academy's name line (the Verified chip may stand beside it, wave 11)
  assert.match(
    frame,
    /<NameLine bar ctx=\{ctx\} prefetch=\{isCurrent\(ctx, "\/"\) \? false : MENU_PREFETCH\} \/>/,
  );
  // the phone menu's and the footer's name lines never prefetch
  assert.equal(frame.match(/<NameLine bar ctx=\{ctx\} \/>/g).length, 1);
  assert.equal(frame.match(/<NameLine ctx=\{ctx\}(?: up)? \/>/g).length, 1);
  assert.match(frame, /className="st-nav"[\s\S]*?<SiteLink[^>]*prefetch=\{MENU_PREFETCH\}/);
  // the client keeps a prefetched page for the minute the site's own copy is reused, nothing more
  assert.match(read("next.config.mjs"), /staleTimes: \{ dynamic: 0, static: 60 \}/);
});

test("no plain internal link: the lint finds one, and the tree has none", () => {
  assert.equal(spa('const a = <a href="/programmes">x</a>;'), 1);
  assert.equal(spa("const a = <a href={pageHref(ctx, all)}>x</a>;"), 1);
  assert.equal(spa('const a = <a href="#content">x</a>;'), 0);
  assert.equal(spa("const a = <a href={`#${id}`}>x</a>;"), 0);
  assert.equal(spa('const a = <a href="mailto:a@b.example">x</a>;'), 0);
  assert.equal(spa("const a = <a href={`tel:${n}`}>x</a>;"), 0);
  assert.equal(spa("const a = <a href={links.callHref}>x</a>;"), 0);
  assert.equal(spa("const a = <a download href={siteDownloadHref(f.key)}>x</a>;"), 0);
  assert.equal(spa('const a = <SiteNavLink href="/x">x</SiteNavLink>;'), 0);
  // a reasoned exception, the one link component, the widget frames and the classic route file
  assert.equal(
    spa("// spa: a consent choice reloads on purpose\nconst a = <a href={choice}>x</a>;"),
    0,
  );
  assert.equal(spa('const a = <a href="/x">x</a>;', "src/components/site/nav-link.tsx"), 0);
  assert.equal(spa('const a = <a href="/x">x</a>;', "src/components/site/widgets/bodies.tsx"), 0);
  assert.equal(spa('const a = <a href="/x">x</a>;', "src/app/[locale]/[[...path]]/page.tsx"), 0);
  for (const dir of ["src/app", "src/components"])
    for (const f of walk(dir).filter((x) => x.endsWith(".tsx")))
      assert.equal(
        spa(read(f), f.split("\\").join("/")),
        0,
        `${f} has a plain internal <a>: use SiteNavLink`,
      );
});

test("the plain anchors that stay say why (a consent choice, the :target lightbox, hand-offs)", () => {
  const consent = read("src", "components", "site", "live", "map-consent.tsx");
  assert.equal((consent.match(/spa: a consent choice/g) ?? []).length, 5);
  const gallery = read("src", "components", "site", "sections", "gallery.tsx");
  assert.equal((gallery.match(/spa: the lightbox/g) ?? []).length, 4);
});

test("forms: client forms use SiteNavLink and the widget frames' forms stay plain", () => {
  for (const f of ["code-form", "details-form", "enquiry-form", "register-form"])
    assert.match(
      read("src", "components", "site", "booking-forms", `${f}.tsx`),
      /from "\.\.\/nav-link"/,
    );
  assert.match(
    read("src", "components", "site", "booking-forms", "code-form.tsx"),
    /plain=\{p\.compact\}/,
  );
  assert.match(
    read("src", "components", "site", "booking-forms", "register-form.tsx"),
    /plain=\{p\.plain\}/,
  );
  assert.match(read("src", "components", "site", "widgets", "forms-register.tsx"), /^\s*plain$/m);
  // the next page after a post is still the client's (the action answers the address)
  assert.match(
    read("src", "components", "site", "booking-forms", "move-on.ts"),
    /router\.push\(next\)/,
  );
});

// --- the edge: what the App Router's data requests are answered with --------------------------------------

const HOST = "https://falcons.sites.academorix.com";
const flight = (headers = {}) =>
  new Response("0:{}", {
    status: 200,
    headers: { "content-type": "text/x-component", ...headers },
  });

test("a soft navigation or prefetch is recognised by RSC or _rsc, a prefetch by its own headers", () => {
  const get = (path, headers) => new Request(`${HOST}${path}`, { headers });
  assert.equal(isRscRequest(get("/programmes", { rsc: "1" })), true);
  assert.equal(isRscRequest(get("/programmes?_rsc=1ab2c")), true);
  assert.equal(isRscRequest(get("/programmes")), false);
  assert.equal(isRscRequest(get("/programmes?sport=swimming")), false);
  assert.equal(isPrefetchRequest(get("/", { rsc: "1", "next-router-prefetch": "1" })), true);
  assert.equal(isPrefetchRequest(get("/", { rsc: "1" })), false);
});

test("Vary: the five request headers that change the answer are named once, case-insensitively, and * stays", () => {
  assert.deepEqual(RSC_VARY, [
    "rsc",
    "next-router-state-tree",
    "next-router-prefetch",
    "next-router-segment-prefetch",
    "next-url",
  ]);
  assert.equal(addVary(null, RSC_VARY), RSC_VARY.join(", "));
  assert.equal(
    addVary("Accept-Encoding, RSC", RSC_VARY),
    "Accept-Encoding, RSC, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, next-url",
  );
  assert.equal(addVary("*", RSC_VARY), "*");
});

test("a data answer is never shared across academies or languages, whatever the app said", () => {
  for (const said of [undefined, "public, max-age=300", "public, s-maxage=60", "max-age=60"]) {
    const out = asRscAnswer(flight(said ? { "cache-control": said } : {}));
    assert.match(out.headers.get("cache-control"), /\bprivate\b/, said);
    assert.doesNotMatch(out.headers.get("cache-control"), /\bpublic\b|s-maxage/);
    for (const h of RSC_VARY) assert.match(out.headers.get("vary"), new RegExp(`\\b${h}\\b`, "i"));
  }
  // the app's own private / no-store answer is kept as it is
  const own = asRscAnswer(flight({ "cache-control": "private, no-cache, no-store, max-age=0" }));
  assert.equal(own.headers.get("cache-control"), "private, no-cache, no-store, max-age=0");
  // a cache that honours Vary (the browser's) keys the answer on host (origin) + path + query + these
  // headers; the language is in the path or is the host's default, the academy is the host: one entry
  // per (host, language, variant), so the same path on two hosts or in two languages never collides
  const key = (url, headers) => {
    const u = new URL(url);
    return [u.host, u.pathname, u.search, ...RSC_VARY.map((h) => headers[h] ?? "")].join("|");
  };
  const keys = new Set([
    key(`${HOST}/programmes?_rsc=a`, { rsc: "1" }),
    key(`${HOST}/ar/programmes?_rsc=a`, { rsc: "1" }),
    key("https://eagles.sites.academorix.com/programmes?_rsc=a", { rsc: "1" }),
    key(`${HOST}/programmes?_rsc=a`, { rsc: "1", "next-router-prefetch": "1" }),
    key(`${HOST}/programmes`, {}),
  ]);
  assert.equal(keys.size, 5);
});

test("a miss, a redirect and a 5xx are not data: the client loads the address itself", () => {
  const miss = asRscAnswer(
    new Response("0:", { status: 404, headers: { "content-type": "text/x-component" } }),
  );
  assert.equal(miss.status, 404);
  assert.match(miss.headers.get("content-type"), /text\/html/);
  assert.equal(miss.headers.get("cache-control"), "no-store");
  assert.equal(miss.body, null);
  const out = asRscAnswer(new Response(null, { status: 503 }));
  assert.equal(out.status, 503);
  assert.match(out.headers.get("content-type"), /text\/html/);
  // a page that answers 200 with HTML (not data) is not passed on as data either
  const html = asRscAnswer(
    new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }),
  );
  assert.equal(html.body, null);
  // a redirect keeps its Location for the client to follow
  const moved = asRscAnswer(
    new Response(null, { status: 308, headers: { location: "https://elite.example/programmes" } }),
  );
  assert.equal(moved.status, 308);
  assert.equal(moved.headers.get("location"), "https://elite.example/programmes");
});

test("a prefetch carries no credential to the app", () => {
  const req = new Request(`${HOST}/programmes?_rsc=x`, {
    headers: {
      rsc: "1",
      "next-router-prefetch": "1",
      cookie: "__Secure-better-auth.session_token=s",
      authorization: "Bearer v",
    },
  });
  const seen = withoutCredentials(req).headers;
  assert.equal(seen.has("cookie"), false);
  assert.equal(seen.has("authorization"), false);
  assert.equal(seen.get("rsc"), "1");
  assert.equal(seen.get("next-router-prefetch"), "1");
});

test("the Worker answers data requests before it draws documents, and never fills a data miss", () => {
  const w = code(read("src", "worker", "custom-worker.mjs"));
  const at = (re) => w.search(re);
  assert.ok(at(/isRscRequest\(request\)/) > 0);
  assert.ok(at(/asRscAnswer\(res\)/) < at(/outageResponse\(request\)/));
  assert.ok(at(/asRscAnswer\(res\)/) < at(/notFoundViewRequest\(request\)/));
  // the credential-stripping fetch stays the one fetch
  assert.match(w, /openNext\.fetch\(withoutCredentials\(request\)/);
  // the CSP keeps connect-src 'self': Next's own data requests are same-origin, nothing else is allowed
  assert.match(read("src", "functions", "security-headers.function.mjs"), /"connect-src 'self'"/);
});

// --- the client effects ---------------------------------------------------------------------------------

test("RouteEffects: scroll, focus, a polite title announcement, the visitor's theme; no storage of its own", () => {
  const src = code(read("src", "components", "site", "route-effects.tsx"));
  assert.match(src, /"use client"/);
  assert.match(src, /aria-live="polite"/);
  assert.match(src, /role="status"/);
  assert.match(src, /said\b/);
  assert.match(src, /setSaid\(document\.title\)/);
  assert.match(src, /lang=\{locale\}/);
  // a new page starts at the top unless it has a fragment or came from Back / Forward
  assert.match(src, /if \(!hash && !back\) window\.scrollTo\(0, 0\)/);
  assert.match(src, /popstate/);
  // focus: the fragment's target, else the page's heading, else the main area
  assert.match(src, /#content h1/);
  assert.match(src, /getElementById\("content"\)/);
  assert.match(src, /focus\(\{ preventScroll: true \}\)/);
  // the visitor's theme is put back before paint
  assert.match(src, /useLayoutEffect\(\(\) => \{\s*applyStoredTheme\(\);\s*\}\);/);
  // Next's own announcer is hidden: this region replaces it
  assert.match(src, /next-route-announcer/);
  // nothing leaves the page and nothing is kept
  assert.doesNotMatch(
    src,
    /fetch\(|sendBeacon|XMLHttpRequest|document\.cookie|localStorage|sessionStorage/,
  );
  // mounted in the revamped layout only (the classic site does not change)
  const layout = read("src", "src", "app", "[locale]", "layout.tsx");
  assert.equal((layout.match(/<RouteEffects/g) ?? []).length, 1);
  assert.ok(
    layout.indexOf("<RouteEffects") <
      layout.indexOf("<html dir={dirFor(locale)} lang={locale} style={style}>"),
  );
});

test("state that must outlive a soft navigation is restored before paint", () => {
  // the app banner (drawn again by the server; the pre-paint script does not run on a client render)
  const banner = code(read("src", "components", "site", "app", "banner-enhance.tsx"));
  assert.match(banner, /useLayoutEffect\(\(\) => \{[\s\S]*?APPBAR_KEY[\s\S]*?bar\.hidden = true/);
  // the phone menu and the branch menu close on a link and when the page changes
  assert.match(
    read("src", "components", "site", "menu-enhance.tsx"),
    /closest\("a"\)\) details\.open = false/,
  );
  assert.match(
    read("src", "components", "site", "pop-enhance.tsx"),
    /closest\("ul a"\)\) details\.open = false/,
  );
  // the sticky booking bar observes the new page's own primary buttons on every page it is drawn on
  assert.match(
    read("src", "components", "site", "sticky-enhance.tsx"),
    /querySelectorAll<HTMLElement>\("\[data-st-primary\]"\)/,
  );
  // the theme switch reads the stored choice (and writes it) in the browser's own storage, no cookie
  const theme = code(read("src", "components", "site", "theme-switch.tsx"));
  assert.match(theme, /export function applyStoredTheme/);
  assert.match(theme, /data-theme-switch"\) !== "on"/);
});

test("the theme switch (ACA-995): arrows follow the reading direction, the editor's preview never stores a choice", () => {
  const theme = code(read("src", "components", "site", "theme-switch.tsx"));
  // In Arabic the next choice sits to the left: Left and Right swap whenever the group reads right
  // to left (the old test looked for a key ending in "Arrow", which no arrow key does).
  assert.match(theme, /const dir = rtl && \/Left\|Right\/\.test\(e\.key\) \? -step : step;/);
  assert.doesNotMatch(theme, /endsWith\("Arrow"\)/);
  // A choice in the preview applies to that view and returns before anything is stored.
  const pick = theme.slice(theme.indexOf("const pick = "), theme.indexOf("const move = "));
  const guard = pick.indexOf('hasAttribute("data-preview")');
  assert.ok(guard > 0, "the preview guard");
  assert.ok(guard < pick.indexOf("localStorage"), "the guard comes before storage");
  assert.match(pick.slice(guard, pick.indexOf("localStorage")), /return;/);
  // The preview's <html> carries the attribute; the published site's does not.
  assert.match(
    read("src", "src", "app", "site-preview", "[locale]", "[token]", "layout.tsx"),
    /data-preview=""/,
  );
  assert.doesNotMatch(read("src", "src", "app", "[locale]", "layout.tsx"), /data-preview/);
});

test("the theme switch (ACA-995): its segmented control is the theming package's, inlined in the site's sheet", async () => {
  const { inlineLibrary, librarySheet } = await import("../build-css.mjs");
  const source = read("src", "styles", "v3", "80-offers-theme.css");
  for (const sheet of ["segmented.css", "segmented-hover.css"]) {
    // exported by @academorix/theming (`./site/*`) and imported by the site's source, once
    const lib = readFileSync(librarySheet(`site/${sheet}`), "utf8");
    assert.match(lib, /\.ax \.st-seg(-m)? /);
    assert.equal(source.split(`@import "@academorix/theming/site/${sheet}";`).length, 2, sheet);
    // tokens only: no colour is written in the library sheet
    assert.doesNotMatch(code(lib), /#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i, sheet);
  }
  // the part's look is written nowhere in the site's own sources (state lists aside)
  assert.doesNotMatch(source, /\.ax \.st-seg(-m)? (\{|> button \{|\.ic \{)/);
  // the build reads the library in place: the switch's parts, the chosen one and hover reach site.css
  const built = code(inlineLibrary(source));
  for (const rule of [
    ".ax .st-seg {",
    ".ax .st-seg-m > button {",
    '.ax .st-seg > button[aria-checked="true"] {',
    "@media (hover: hover)",
  ])
    assert.ok(built.includes(rule), rule);
  const css = read("public", "v3", "site.css");
  assert.ok(css.includes(".ax .st-seg{"), "site.css holds the segmented control");
  // the component draws the library's classes
  assert.match(
    read("src", "components", "site", "theme-switch.tsx"),
    /"st-seg st-seg-m" : "st-seg"/,
  );
});
