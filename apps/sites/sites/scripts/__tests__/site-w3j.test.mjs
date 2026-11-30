/**
 * Wave 3j on the public site (15 Nov 2026): the policy text drawn with the server's own grammar, a
 * team card's latest result, the hub's free address forwarding to its main one, and source guards for
 * the pieces the backend's new fields feed: the download's button words, the app section's switches,
 * a partner's pictogram, a post that is gone, a form section's words after sending on the trial and
 * registration done pages, and the news small markup.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { latestLine } from "../../src/functions/latest.function.ts";
import { inline, plainText, policyBlocks } from "../../src/functions/policy-text.function.ts";
import { hubForwardTo } from "../../src/functions/seo.function.ts";
import {
  contentSecurityPolicy,
  isFormPath,
} from "../../src/functions/security-headers.function.mjs";
import { W } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const serverPolicy = readFileSync(
  join(
    SITES,
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "domain",
    "src",
    "core",
    "site",
    "site-words.ts",
  ),
  "utf8",
);

// --- one grammar with the server ---------------------------------------------------------------------

/** The regular expressions of a source, as written (`/…/flags`). */
const regexes = (src) => src.match(/\/(?![/*])(?:\\.|\[(?:\\.|[^\]])*\]|[^/\n\\])+\/[a-z]*/g) ?? [];

test("the policy text uses the server's expressions for the address, the link and the heading", () => {
  const fn = serverPolicy.slice(
    serverPolicy.indexOf("export function policySafeHref"),
    serverPolicy.indexOf("/** What is wrong with a policy"),
  );
  assert.ok(fn.includes("policyRichProblems"), "the server's check was found");
  const site = read("src", "functions", "policy-text.function.ts");
  // The three address rules (https, mailto / tel, a page of the site) and the whole-link shape.
  const address = regexes(fn.slice(0, fn.indexOf("/** What is wrong with one paragraph")));
  assert.equal(address.length >= 3, true);
  for (const r of address.slice(0, 3)) assert.ok(site.includes(r), `the site lacks ${r}`);
  assert.ok(site.includes(String.raw`/\[([^\]]*)\]\(([^)]*)\)/g`), "the link shape");
  assert.ok(fn.includes(String.raw`/\[([^\]]*)\]\(([^)]*)\)/g`), "the server's link shape");
  // The heading is `### ` and a word; the site starts a heading on the same prefix.
  assert.ok(fn.includes("/^### \\S/"));
  assert.ok(site.includes('startsWith("### ")'));
});

test("whatever the server lets through is drawn as the mark it was written as", () => {
  // Bold may hold a link, as the server allows (`**` pairs even, the link safe).
  const [para] = inline("Read **the [terms](/terms) first** please");
  assert.equal(para?.kind, "text");
  const bold = inline("Read **the [terms](/terms) first** please")[1];
  assert.equal(bold?.kind, "bold");
  assert.deepEqual(bold?.kind === "bold" ? bold.parts.map((p) => p.kind) : [], [
    "text",
    "link",
    "text",
  ]);
  assert.equal(
    plainText(policyBlocks(["Read **the [terms](/terms) first** please"])),
    "Read the terms first please",
  );
  // A link with no words, or with an address that is not allowed, is words, never a link.
  assert.equal(
    inline("[](https://x.example)").some((p) => p.kind === "link"),
    false,
  );
  assert.equal(
    inline("[a](javascript:x)").some((p) => p.kind === "link"),
    false,
  );
  // A star inside bold is kept (the server counts pairs of `**` only).
  const star = inline("**5*5**")[0];
  assert.equal(star?.kind === "bold" && star.text, "5*5");
});

test("the policy page marks a link that leaves the site", () => {
  const src = read("src", "components", "site", "generated", "policy.tsx");
  // Through the one link that leaves (the mark after the words, a new tab, said to a screen reader).
  assert.match(src, /p\.external \? \(\s*<ExtLink className="st-ilink"/);
});

// --- a team card's latest result ---------------------------------------------------------------------

test("a team card's latest result is said in the visitor's language, with Latin digits", () => {
  const latest = { outcome: "won", us: 3, them: 1, on: "2026-11-08", opponent: null };
  assert.equal(latestLine(W.en.live, "en", latest), "Latest: won 3 to 1 on 8 Nov");
  assert.equal(
    latestLine(W.en.live, "en", { ...latest, outcome: "drew", us: 2, them: 2, on: "2026-11-09" }),
    "Latest: drew 2 to 2 on 9 Nov",
  );
  assert.equal(
    latestLine(W.en.live, "en", { ...latest, outcome: "lost", us: 1, them: 2 }),
    "Latest: lost 1 to 2 on 8 Nov",
  );
  const ar = latestLine(W.ar.live, "ar", latest);
  assert.match(ar, /3/);
  assert.equal(/[٠-٩]/.test(ar), false, ar);
  assert.equal(/[A-Za-z]{3}/.test(ar), false, "no English left in Arabic");
  const ru = latestLine(W.ru.live, "ru", latest);
  assert.match(ru, /3:1/);
  // Nothing: no result, a day that is not a day, a catalogue without the phrase.
  assert.equal(latestLine(W.en.live, "en", null), "");
  assert.equal(latestLine(W.en.live, "en", { ...latest, on: "soon" }), "");
  assert.equal(latestLine({}, "en", latest), "");
  const card = read("src", "components", "site", "live", "programme-card.tsx");
  assert.match(card, /latestLine\(ctx\.words\.live, ctx\.locale, item\.latest\)/);
  assert.match(card, /<Ic name="trophy" \/>/);
});

// --- the hub's free address --------------------------------------------------------------------------

test("the hub's free address forwards to its main address, the same page in the same language", () => {
  const hub = { primaryHost: "horizon.example" };
  assert.equal(hubForwardTo(hub, "horizon.sites.example", "/"), "https://horizon.example");
  assert.equal(hubForwardTo(hub, "horizon.sites.example", "/ar"), "https://horizon.example/ar");
  // Already there, or no host to compare (a local server): no forward.
  assert.equal(hubForwardTo(hub, "horizon.example", "/"), null);
  assert.equal(hubForwardTo(hub, null, "/"), null);
  const page = read("src", "components", "site", "generated", "org.tsx");
  assert.match(page, /hubForwardTo\(\s*input\.found,\s*input\.host,/);
  // A temporary redirect (the main address can be changed back), never a permanent one.
  assert.equal(/permanentRedirect/.test(page), false);
});

// --- the backend's new fields ------------------------------------------------------------------------

test("the download button uses the section's own words, from the typed field", () => {
  const src = read("src", "components", "site", "sections", "download.tsx");
  assert.match(src, /t\(ctx, s\.label\) \|\| w\.downloadPdf/);
  assert.equal(/as \{ label\?: SiteText \}/.test(src), false, "no cast: the field is typed");
});

test("the app section draws each badge and the QR card only while its switch is on", () => {
  const src = read("src", "components", "site", "sections", "app.tsx");
  for (const k of ["appStore", "googlePlay", "qr"]) assert.match(src, new RegExp(`"${k}"`));
  assert.match(src, /siteAppSectionOn\(s, "qr"\)/);
  const parts = read("src", "components", "site", "app", "parts.tsx");
  assert.match(parts, /show\?\.appStore === false \? null/);
  assert.match(parts, /show\?\.googlePlay === false \? null/);
  assert.match(parts, /if \(!apple && !play\) return null/);
});

test("a partner without a logo shows the pictogram the academy chose, else the award mark", () => {
  const src = read("src", "components", "site", "sections", "partners.tsx");
  assert.match(src, /it\.icon \? <Pictogram name=\{it\.icon\} \/> : <Ic name="award"/);
  // Links that leave the site carry the mark after their words (ExtLink writes it).
  assert.match(src, /<ExtLink className=\{cls\} href=\{it\.href\} label=\{name\} v2=\{ctx\.v2\}>/);
});

test("a post that is gone leaves one quiet line and the title, no card and no link", () => {
  const src = read("src", "components", "site", "sections", "social.tsx");
  const gone = src.slice(
    src.indexOf("if (s.gone)"),
    src.indexOf("return (", src.indexOf("if (s.gone)") + 40),
  );
  assert.match(gone, /w\.postGone/);
  assert.match(gone, /className="st-unavail"/);
  assert.equal(/<a\b|href=/.test(gone), false);
  assert.ok(W.en.kinds.postGone && W.ar.kinds.postGone && W.ru.kinds.postGone);
});

test("the trial and registration done pages show the form section's words after sending", () => {
  const frame = read("src", "components", "site", "booking-forms", "frame.tsx");
  assert.match(frame, /export function formDoneWords\(/);
  assert.match(frame, /sec\.kind !== "form" \|\| sec\.variant !== variant/);
  assert.match(
    read("src", "components", "site", "booking-forms", "trial.tsx"),
    /words=\{formDoneWords\(ctx, "trial"\)\}/,
  );
  assert.match(
    read("src", "components", "site", "booking-forms", "register.tsx"),
    /words=\{formDoneWords\(ctx, "register"\)\}/,
  );
});

test("a news post draws italic, lists and a quote as elements", () => {
  const src = read("src", "components", "site", "news", "parts.tsx");
  assert.match(src, /p\.t === "italic"/);
  assert.match(src, /b\.t === "ul" \|\| b\.t === "ol"/);
  assert.match(src, /<blockquote key=\{i\}>/);
  assert.equal(/dangerouslySetInnerHTML/.test(src), false);
  const css = read("src", "styles", "v3", "blocks", "81-blocks.css");
  assert.match(css, /\.w4-prose blockquote/);
});

// --- the security decision: the form check script stays on form paths ---------------------------------

test("the security check's script loads on the form paths only, never on Home", () => {
  // Board EditorSectionForm draws a register or question form in place on Home; the site keeps the
  // check's script on the form paths (owner / lead decision, 15 Nov night): on any other page the
  // form section shows its words and a button to the form's page.
  for (const p of ["/", "/ar", "/camps", "/about", "/programmes"]) {
    assert.equal(isFormPath(p), false, p);
    assert.equal(/challenges\.cloudflare\.com/.test(contentSecurityPolicy(p)), false, p);
  }
  for (const p of ["/trial", "/register/done", "/contact", "/~embed/enquiry"]) {
    assert.equal(isFormPath(p), true, p);
  }
  const form = read("src", "components", "site", "sections", "form.tsx");
  assert.match(form, /ctx\.page\.path !== home/);
  assert.match(form, /w\.formElsewhere/);
});

test("unused kit rules of the app sheet are gone", () => {
  const css = read("src", "styles", "v3", "app", "80-app.css");
  assert.equal(/ap-sec-app|\.ap-own\b/.test(css), false);
});
