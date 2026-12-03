#!/usr/bin/env node
/* ACA-2199 (threat model F-01): no emailed or texted one-time link is consumed by a plain GET, so a mail scanner,
   a link preview or a prefetch can neither spend it nor get a session. This is the inventory over EVERY public
   (`auth: false`) endpoint that answers GET: each one is classified here, with why it is safe. A new public GET
   endpoint fails this test until someone says what it does (and puts any consuming step behind a POST).

   Better Auth's own GET routes, behind `/auth/*path`, have their own inventory against the running library
   (services/id/identity/src/modules/identity/__tests__/one-time-links-better-auth.test.ts); the guard is one-time-links.ts. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

/**
 * GUARDED    one-time links behind it are answered by a page on GET; only a POST consumes (tested per link type).
 * POST_ONLY  GET answers a confirmation page (a dated legacy path row: one 303 to it); only the POST changes
 *            anything (tested below on services/platform/service-kit/link-page.ts: GET and HEAD reach no write).
 * READ       reads (or redirects, or counts a multi-use scan); never spends a single-use link or starts a session.
 * OAUTH      a protocol callback bound to a state the signed-in browser started (or the start of one).
 * WEBHOOK    a provider's subscription handshake.
 * DEV        not found outside local development and tests (devSignInAllowed, or openDevSeedAllowed for the
 *            open /dev/seed* endpoints: the same rule, Encore's local cloud running development or test only).
 * TEST_ENV   not found in production; local, dev, previews and staging only, behind a verified Cloudflare
 *            Access token outside local (testEnvOnly, services/platform/service-kit/test-env-only.ts). Never starts a session.
 */
const PUBLIC_GET = {
  "* /auth/*path": [
    "GUARDED",
    "Better Auth: magic link, email verification, delete-account (one-time-links.ts)",
  ],
  "* /marketing/confirm": [
    "POST_ONLY",
    "double opt-in confirm link of a contact import, token in the fragment (ACA-2952 f2; serveLinkPage, marketing/imports.ts)",
  ],
  "* /marketing/confirm/:token": [
    "POST_ONLY",
    "LEGACY double opt-in confirm link (ACA-2952 f2): GET answers one 303 to the fragment form, POST confirms; 410 after 2027-01-31 (serveLegacyLinkPage, marketing/imports.ts)",
  ],
  "* /marketing/unsubscribe": [
    "POST_ONLY",
    "marketing email unsubscribe, token in the fragment (ACA-2952 f2; serveLinkPage, marketing/api-consent.ts)",
  ],
  "* /marketing/unsubscribe/:token": [
    "POST_ONLY",
    "LEGACY marketing email unsubscribe (ACA-2952 f2): GET answers one 303 to the fragment form, POST unsubscribes; 410 after 2027-01-31 (serveLegacyLinkPage, marketing.test.ts)",
  ],
  "* /mcp": [
    "READ",
    "MCP for outside assistants: GET answers 405 (POST only, OAuth bearer in the Authorization header, a token in the address refused); spends nothing, no session (assistant/mcp/endpoint.ts)",
  ],
  "* /people/leads/unsubscribe": [
    "POST_ONLY",
    "CRM lead unsubscribe, token in the fragment (ACA-2952 f2; serveLinkPage, crm/lead-unsubscribe.ts)",
  ],
  "* /people/leads/unsubscribe/:token": [
    "POST_ONLY",
    "LEGACY CRM lead unsubscribe (ACA-2952 f2): GET answers one 303 to the fragment form, POST unsubscribes; 410 after 2027-01-31 (serveLegacyLinkPage, lead-unsubscribe-link.test.ts)",
  ],
  "* /scim/v2/*path": [
    "READ",
    "SCIM with the directory's bearer token; GET reads, writes are POST/PUT/PATCH/DELETE",
  ],
  "GET /.well-known/oauth-protected-resource": [
    "READ",
    "RFC 9728 protected-resource metadata of /mcp (public facts, multi-use)",
  ],
  "GET /.well-known/oauth-protected-resource/mcp": [
    "READ",
    "RFC 9728 protected-resource metadata of /mcp (public facts, multi-use)",
  ],
  "GET /assistant/public/help/status": ["READ", "help assistant availability"],
  "GET /assistant/public/docs-help/status": ["READ", "Help Centre Assistant availability"],
  "GET /commerce/connect/oauth-return": ["OAUTH", "Stripe Connect onboarding return"],
  "GET /commerce/pay-links/:token": [
    "READ",
    "LEGACY (ACA-2952 u5, f2; the body form is POST /commerce/pay-links/view): answers only the moved hint (never the amount) until it is deleted after 2026-12-15; the payment is a POST intent + signed webhook",
  ],
  "GET /dev/demo-accounts": ["TEST_ENV", "the seed account list of the Dev tools drawer"],
  "GET /dev/signup-outbox": ["DEV", "the last emailed link, for local tests"],
  "GET /dev/seed-world/runs/:runId": [
    "DEV",
    "the status of a local demo-world seed run, read from memory; spends nothing, no session",
  ],
  "GET /signup/availability": ["READ", "whether self-serve sign-up is open"],
  "GET /signup/slug-availability": ["READ", "whether a workspace address is free"],
  "GET /config/bootstrap": ["READ", "app bootstrap; an invite token is only a branding hint"],
  "GET /feeds/:feedId": [
    "READ",
    "calendar feed `/feeds/<id>.ics?t=` (ACA-2952 f2: the token in the query of a sensitive endpoint); multi-use, revocable, reads the ICS only, no session",
  ],
  "GET /feeds/:feedId/:token": [
    "READ",
    "LEGACY calendar feed path form (ACA-2952 f2): serves the same multi-use, revocable ICS through 2027-01-31 and marks the feed for 'Update your calendar link', then 410; no session",
  ],
  "GET /go": [
    "READ",
    "the secure short link page (`go.<apex>/#c=`, ACA-2952 f2): a static page with no code on the wire; its script exchanges the fragment's code by POST /go/exchange; spends nothing on GET, no session",
  ],
  "GET /go/:code": [
    "READ",
    "short link redirect (multi-use): a public code is a name, a bare 302 or the gone text; a secure code only in its legacy window",
  ],
  "GET /go/l/:code": ["READ", "marketing short link redirect, counts a scan (multi-use)"],
  "GET /health": ["READ", "health check"],
  "GET /health/deep": ["READ", "health check"],
  "GET /health/payments-webhook": ["READ", "health check (ACA-2933)"],
  "GET /health/pubsub": ["READ", "health check (ACA-2933)"],
  "GET /iam/invites/pending": [
    "READ",
    "whether this browser holds an opened staff invite (httpOnly cookie); spends nothing, no session: accept is a signed-in POST",
  ],
  "GET /integrations/calendar/google/callback": ["OAUTH", "calendar connect callback, state-bound"],
  "GET /integrations/calendar/microsoft/callback": [
    "OAUTH",
    "calendar connect callback, state-bound",
  ],
  "GET /integrations/footbar/callback": ["OAUTH", "Footbar connect callback, state-bound"],
  "GET /integrations/meta-ads/callback": ["OAUTH", "Meta ad account connect callback, state-bound"],
  "GET /internal/deploy/migrations": [
    "READ",
    "deploy guard: migration versions per database behind X-Deploy-Guard-Token (404 without it); no link, no session (config/deploy-guard.ts)",
  ],
  "GET /internal/deploy/rolls": [
    "READ",
    "roll ledger (ACA-2851 r3): this environment's roll records behind X-Deploy-Guard-Token (404 without it); reads only, nothing consumed; no link, no session (config/deploy-guard.ts)",
  ],
  "GET /notifications/webhooks/whatsapp": ["WEBHOOK", "Meta hub.challenge verification"],
  "GET /oauth/jwks": [
    "READ",
    "the OAuth server's public signing keys (identity/oauth/token.ts): public facts, no link, no session",
  ],
  "GET /oauth/metadata": [
    "READ",
    "RFC 8414 OAuth server metadata (identity/oauth/token.ts): public facts, no link, no session",
  ],
  "GET /ops/seed-demo/runs/:runId": ["READ", "demo seed run status behind X-Seed-Key"],
  "GET /people/invites/preview/:token": [
    "READ",
    "LEGACY invite preview for older app builds (ACA-2952 R1: the body form is POST /people/invites/preview); SERVES the preview until 2026-12-15 while identity.appLinksInFragment is OFF in production (CTO ruling, 0% trace sampling), the redirect hint only once it is ON; accepting is PUT with a session",
  ],
  "GET /people/public/:tenantId/registration-options": ["READ", "public registration form options"],
  "GET /platform/residency": [
    "READ",
    "where academy data is served from now (ACA-3137 h3): region keys only, public and cacheable, no person, no tenant",
  ],
  "GET /public/authority/invitations/:token": [
    "READ",
    "LEGACY invitation lookup (ACA-2952 u5, f2; the body form is POST /public/authority/invitations/lookup): answers only `unknown` until it is deleted after 2026-12-15; accepting is POST with a session",
  ],
  "GET /public/console-content": [
    "READ",
    "the console sign-in / sign-up slides (public words, rate-limited per visitor, no person)",
  ],
  "GET /public/marketing/l/:code": [
    "READ",
    "marketing short link lookup, counts a scan (multi-use)",
  ],
  "GET /public/shares/:token": [
    "READ",
    "LEGACY shared card / report view (ACA-2952 f2; the body form is POST /public/shares/view): answers only a null snapshot until it is deleted after 2026-12-15",
  ],
  "GET /public/sign-in/context": ["READ", "sign-in page branding"],
  "GET /public/sso/oidc/callback": ["OAUTH", "SSO OIDC callback, state-bound"],
  "GET /public/sso/saml/metadata/:id": ["READ", "SAML SP metadata"],
  "GET /public/sso/start": ["OAUTH", "starts SSO with a fresh state"],
  "GET /public/tenancy/slug-moves/:slug": ["READ", "old workspace address to new"],
  "GET /sites/bar": ["READ", "academy website bar: a campaign's public words, no person"],
  "GET /sites/data": ["READ", "academy website data"],
  "GET /sites/download/:key": [
    "READ",
    "a PDF on the live site: a fresh short-lived signed URL per request (multi-use), no cookie",
  ],
  "GET /sites/forms/config": [
    "READ",
    "the sites Worker's form setup behind its token; hands out a fresh form stamp, spends nothing",
  ],
  "GET /sites/holding": [
    "READ",
    "academy website holding page (coming soon, password, maintenance): public branding and the page's contact, no person (marketing/site-visibility.ts)",
  ],
  "GET /sites/image": [
    "READ",
    "a picture on the live site: a fresh short-lived signed URL per request (multi-use), no cookie",
  ],
  "GET /sites/news": ["READ", "academy website news list"],
  "GET /sites/news/post": ["READ", "one academy website news post"],
  "GET /sites/preview": ["READ", "academy website preview"],
  "GET /sites/resolve": ["READ", "academy website host lookup"],
  "GET /sites/search": [
    "READ",
    "academy website search (ACA-2482): the host's live published pages, a path, title and extract per hit, no person (marketing/site-search.ts)",
  ],
  "GET /sites/tours": [
    "READ",
    "the academy's published venue tours (places only, no person; rate-limited, the same not_found for every miss)",
  ],
  "GET /sites/widget-access": [
    "READ",
    "the allowed embedding sites of a working widget key (public facts, multi-use)",
  ],
  "GET /sites/words": ["READ", "academy website words"],
  "GET /website/public/catalogue": ["READ", "public website catalogue"],
  "GET /website/public/privacy-lead": [
    "READ",
    "the platform Privacy Lead role and role address (settings read, rate-limited per visitor)",
  ],
  "GET /website/public/promotions": ["READ", "public website promotions"],
  "GET /website/public/providers": ["READ", "public website providers"],
  "GET /website/public/redirects": ["READ", "public website redirects"],
  "GET /website/public/status": ["READ", "public website status"],
};

/*
 * The scanner (ACA-2233 item 2). It reads every `api(` / `api<…>(` / `api.raw(` / `api.stream…(` / `api.static(` call
 * of a file that imports `encore.dev/api`, with comments blanked out and strings, template literals, nested braces
 * and generics respected, and judges the options object's TOP-LEVEL properties. It FAILS on what it cannot read
 * instead of skipping it: an options argument that is not an object literal, a spread, or (for an endpoint that may
 * be public) an `expose`, `auth`, `method` or `path` that is not a literal (a variable, a template with `${}`).
 * Encore's defaults: `expose` and `auth` are false when absent; a stream endpoint is a GET (WebSocket upgrade); an
 * endpoint with no method, or a static one, is listed as answering GET.
 */

/** Source with every comment replaced by spaces (strings and template literals kept as they are). */
export function blankComments(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  // Each open template literal's `${` depth, so a `}` closes the right thing.
  const templates = [];
  let braces = 0;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    // A `/` after an operator or an opening bracket starts a regular expression, not a division.
    if (c === "/" && d !== "/" && d !== "*" && "(,=:[!&|?{};+-*%<>~^\n".includes(before(out))) {
      // A regular expression literal: copy it whole (a `//` or a quote inside it is not a comment or a string).
      let j = i + 1;
      let cls = false;
      while (j < n && src[j] !== "\n" && (cls || src[j] !== "/")) {
        if (src[j] === "\\") j++;
        else if (src[j] === "[") cls = true;
        else if (src[j] === "]") cls = false;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && d === "/") {
      const e = src.indexOf("\n", i);
      const stop = e < 0 ? n : e;
      out += " ".repeat(stop - i);
      i = stop;
    } else if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      const stop = e < 0 ? n : e + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "`") {
      const j = templateEnd(src, i + 1);
      if (j.interp) {
        out += src.slice(i, j.at + 2);
        templates.push(braces);
        i = j.at + 2;
      } else {
        out += src.slice(i, j.at + 1);
        i = j.at + 1;
      }
    } else if (c === "{") {
      braces++;
      out += c;
      i++;
    } else if (c === "}") {
      if (templates.length && templates[templates.length - 1] === braces) {
        // Back inside the template literal: copy up to its end or its next `${`.
        templates.pop();
        const j = templateEnd(src, i + 1);
        if (j.interp) {
          out += src.slice(i, j.at + 2);
          templates.push(braces);
          i = j.at + 2;
        } else {
          out += src.slice(i, j.at + 1);
          i = j.at + 1;
        }
      } else {
        braces--;
        out += c;
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** The last character before the end of `out` that is not a space ("\n" at the start: a regex may begin there). */
function before(out) {
  for (let k = out.length - 1; k >= 0; k--) if (!/\s/.test(out[k])) return out[k];
  return "\n";
}

/** From inside a template literal: the index of its closing backtick, or of the next `${` (interp). */
function templateEnd(src, i) {
  while (i < src.length) {
    if (src[i] === "\\") i += 2;
    else if (src[i] === "`") return { at: i, interp: false };
    else if (src[i] === "$" && src[i + 1] === "{") return { at: i, interp: true };
    else i++;
  }
  return { at: src.length, interp: false };
}

/** Index just past the bracket that closes the one at `i` (`{`, `(`, `[`, `<`), strings and templates skipped. */
function closeOf(src, i) {
  const open = src[i];
  const close = { "{": "}", "(": ")", "[": "]", "<": ">" }[open];
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '"' || c === "'") {
      let k = j + 1;
      while (k < src.length && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      j = k;
    } else if (c === "`") {
      let k = j + 1;
      for (;;) {
        const t = templateEnd(src, k);
        if (!t.interp) {
          j = t.at;
          break;
        }
        k = closeOf(src, t.at + 1);
      }
    } else if (c === "=" && src[j + 1] === ">" && open === "<") {
      j++; // `=>` inside a generic argument is not a closing angle
    } else if (c === open) depth++;
    else if (c === close && --depth === 0) return j + 1;
  }
  return -1;
}

/** The top-level `key: value` texts of an object literal's body (null when one is not of that shape). */
function topLevelProps(body) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let j = 0; j < body.length; j++) {
    const c = body[j];
    if (c === '"' || c === "'" || c === "`") {
      const end = c === "`" ? closeTemplate(body, j) : closeString(body, j);
      j = end;
    } else if ("{([".includes(c)) depth++;
    else if ("})]".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      parts.push(body.slice(from, j));
      from = j + 1;
    }
  }
  parts.push(body.slice(from));
  const props = new Map();
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(?:([A-Za-z_$][\w$]*)|"([^"]*)"|'([^']*)')\s*:\s*([\s\S]*)$/.exec(part);
    if (!m) return { props, odd: part }; // a spread, a shorthand or a computed key: not readable
    props.set(m[1] ?? m[2] ?? m[3], m[4].trim());
  }
  return { props, odd: null };
}
const closeString = (s, j) => {
  let k = j + 1;
  while (k < s.length && s[k] !== s[j]) k += s[k] === "\\" ? 2 : 1;
  return k;
};
const closeTemplate = (s, j) => {
  let k = j + 1;
  for (;;) {
    const t = templateEnd(s, k);
    if (!t.interp) return t.at;
    k = closeOf(s, t.at + 1);
    if (k < 0) return s.length;
  }
};

/** A string literal's value ("…", '…', or `…` with no `${}`), else null. */
function literalString(v) {
  const m = /^"([^"\\]*)"$|^'([^'\\]*)'$|^`([^`$\\]*)`$/.exec(v ?? "");
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

/**
 * Every endpoint call in `src` (a file's text), judged: { public, key } for an exposed endpoint with auth off that
 * answers GET, or { unreadable } for one this scanner cannot judge. Exported for its own test below.
 */
export function scanEndpoints(src) {
  const code = blankComments(src);
  const out = [];
  const call = /(?<![\w$.])api(\.raw|\.streamIn|\.streamOut|\.streamInOut|\.static)?\s*(?=[<(])/g;
  for (const m of code.matchAll(call)) {
    let i = m.index + m[0].length;
    const line = code.slice(0, m.index).split("\n").length;
    if (code[i] === "<") {
      i = closeOf(code, i);
      if (i < 0) {
        out.push({ unreadable: `line ${line}: generic arguments` });
        continue;
      }
      while (/\s/.test(code[i] ?? "")) i++;
    }
    if (code[i] !== "(") continue; // `api<T>` used as a type, not a call
    i++;
    while (/\s/.test(code[i] ?? "")) i++;
    if (code[i] !== "{") {
      out.push({ unreadable: `line ${line}: the options are not an object literal` });
      continue;
    }
    const end = closeOf(code, i);
    if (end < 0) {
      out.push({ unreadable: `line ${line}: unbalanced options object` });
      continue;
    }
    const { props, odd } = topLevelProps(code.slice(i + 1, end - 1));
    if (odd) {
      out.push({ unreadable: `line ${line}: options entry \`${odd.slice(0, 40)}\`` });
      continue;
    }
    const flag = (k) => {
      if (!props.has(k)) return false;
      const v = props.get(k);
      return v === "true" ? true : v === "false" ? false : undefined;
    };
    const expose = flag("expose");
    const auth = flag("auth");
    if (expose === undefined || auth === undefined) {
      // Could be public: never skipped silently.
      if (expose !== false && auth !== true)
        out.push({ unreadable: `line ${line}: expose / auth is not a literal` });
      continue;
    }
    if (!expose || auth) continue;
    const kind = m[1] ?? "";
    let methods;
    if (kind.startsWith(".stream") || kind === ".static" || !props.has("method")) methods = ["GET"];
    else {
      const v = props.get("method");
      const one = literalString(v);
      if (one !== null) methods = [one];
      else if (/^\[[\s\S]*\]$/.test(v)) {
        const items = v
          .slice(1, -1)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
          .map(literalString);
        methods = items.length && items.every((x) => x !== null) ? items : undefined;
      }
    }
    if (!methods) {
      out.push({ unreadable: `line ${line}: method is not a literal` });
      continue;
    }
    if (!methods.some((x) => x === "GET" || x === "*")) continue;
    const path = literalString(props.get("path"));
    if (path === null) {
      out.push({ unreadable: `line ${line}: path is missing or not a literal` });
      continue;
    }
    out.push({ key: `${methods.includes("*") ? "*" : "GET"} ${path}` });
  }
  return out;
}

/**
 * Every exposed `auth: false` endpoint that answers GET, as "METHOD /path" → file, and every call the scanner could
 * not judge (file and why).
 */
function publicGetEndpoints() {
  const files = execFileSync("git", ["-C", repo, "ls-files", "services/**/*.ts"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (f) => f && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && !f.includes("node_modules"),
    );
  const found = new Map();
  const unreadable = [];
  for (const f of files) {
    const src = readFileSync(join(repo, f), "utf8");
    if (!/from\s+["']encore\.dev\/api["']/.test(src)) continue;
    for (const r of scanEndpoints(src)) {
      if (r.unreadable) unreadable.push(`${f} ${r.unreadable}`);
      else found.set(r.key, f);
    }
  }
  return { found, unreadable };
}

const { found, unreadable } = publicGetEndpoints();

/** The `{ … }` block that opens at the first `{` at or after `from` in `src`, or "" when there is none. */
function blockAt(src, from) {
  const open = src.indexOf("{", from);
  if (open < 0) return "";
  const end = closeOf(src, open);
  return end < 0 ? "" : src.slice(open, end);
}

/** The body (`{ … }`) of `function name(…)` in `src`, or "" when the file has no such function. */
function functionBody(src, name) {
  const at = src.search(new RegExp(`function ${name}\\s*\\(`));
  if (at < 0) return "";
  const params = closeOf(src, src.indexOf("(", at));
  return params < 0 ? "" : blockAt(src, params);
}

/**
 * The handler argument (trimmed text) of the `api.raw(` call whose options name `path`, in `src` with comments
 * blanked, or null when no raw endpoint in it has that path.
 */
function rawHandlerOf(src, path) {
  for (const m of src.matchAll(/(?<![\w$.])api\.raw\(\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const end = closeOf(src, open);
    if (end < 0) continue;
    const { props } = topLevelProps(src.slice(open + 1, end - 1));
    if (literalString(props.get("path")) !== path) continue;
    const close = closeOf(src, src.indexOf("(", m.index));
    return src
      .slice(end, close - 1)
      .trim()
      .replace(/^,\s*/, "")
      .replace(/,$/, "")
      .trim();
  }
  return null;
}

test("the scanner reads every endpoint call: nothing is skipped because it could not be parsed", () => {
  assert.deepEqual(
    unreadable,
    [],
    `write these options as literals (or teach the scanner in packages/academorix/cli/__tests__/ci/one-time-links-inventory.test.mjs): ${unreadable.join("; ")}`,
  );
});

test("the scanner reads nested braces, single quotes, templates, generics and comments, and fails on the rest", () => {
  const scan = (src) => scanEndpoints(src);
  assert.deepEqual(
    scan(`export const a = api(
      // a comment with api.raw( in it
      { expose: true, auth: false, method: 'GET', path: '/one', sensitive: { x: { y: 1 } } }, f);
      export const b = api<Req, Promise<Res>>({ expose: true, method: "GET", path: \`/two/:id\` }, async () => ({}));
      export const c = api.raw({ path: "/three", expose: true, auth: false, method: ["POST", "GET"] }, f);
      export const d = api({ expose: true, auth: true, method: "GET", path: "/private" }, f);
      export const e = api({ expose: false, method: "GET", path: "/internal" }, f);
      export const g = api.streamOut({ expose: true, path: "/stream" }, f);`),
    [{ key: "GET /one" }, { key: "GET /two/:id" }, { key: "GET /three" }, { key: "GET /stream" }],
  );
  const bad = [
    "api(options, f)",
    'api({ ...base, path: "/x" }, f)',
    'api({ expose: true, auth: false, method: "GET", path: PATH }, f)',
    'api({ expose: true, auth: false, method: "GET", path: `/x/${id}` }, f)',
    'api({ expose: isPublic, method: "GET", path: "/x" }, f)',
    'api({ expose: true, auth: false, method: M, path: "/x" }, f)',
  ];
  for (const src of bad) assert.ok(scan(src)[0]?.unreadable, src);
});

test("the scan finds the public GET endpoints (it is not empty)", () => {
  assert.ok(found.size >= 20, `found only ${found.size}`);
  assert.ok(found.has("* /auth/*path"), "the Better Auth mount");
});

test("every public GET endpoint is classified: nothing new consumes a link on GET unseen", () => {
  const unlisted = [...found.keys()].filter((k) => !(k in PUBLIC_GET));
  assert.deepEqual(
    unlisted,
    [],
    `classify in packages/academorix/cli/__tests__/ci/one-time-links-inventory.test.mjs (and keep any consuming step behind a POST): ${unlisted.join(", ")}`,
  );
});

test("the inventory lists nothing that is gone", () => {
  const stale = Object.keys(PUBLIC_GET).filter((k) => !found.has(k));
  assert.deepEqual(stale, [], `remove from the inventory: ${stale.join(", ")}`);
});

/*
 * POST_ONLY (ACA-2952 trace leak f2): every such route hands the WHOLE request to services/platform/service-kit/link-page.ts, the
 * fragment form to `serveLinkPage` and its dated legacy path row (`<path>/:token`) to `serveLegacyLinkPage`, with the
 * service's `LinkPage` (words, rate limit, and its one write `act`). So "a GET never writes" is proven in two parts:
 * each route's handler is exactly that hand-off (nothing of its own runs first), and in the library GET is answered
 * and returned before anything can write: a page with the POST form (fragment form) or one 303 to that page (legacy
 * row); any other method but POST (HEAD included) is a 405; `act` is reached only through `write`, called once,
 * after both. Behaviour per link type stays with the services' own tests (marketing.test.ts,
 * lead-unsubscribe-link.test.ts) on the test track.
 */
test("the POST_ONLY links answer GET with a page and consume only on POST", () => {
  const LINK_PAGE = "services/platform/service-kit/link-page.ts";
  const lib = blankComments(readFileSync(join(repo, LINK_PAGE), "utf8"));
  const acts = [...lib.matchAll(/\.act\(/g)];
  assert.equal(acts.length, 1, `${LINK_PAGE}: the page's write (act) is called in one place only`);
  assert.match(
    functionBody(lib, "write"),
    /\bp\.act\(token\)/,
    `${LINK_PAGE}: act runs inside write`,
  );
  const serves = {
    serveLinkPage: /fragmentForm\(/,
    serveLegacyLinkPage: /resp\.statusCode = 303;[\s\S]*?legacyLinkLocation\(/,
  };
  for (const [name, getAnswer] of Object.entries(serves)) {
    const body = functionBody(lib, name);
    assert.ok(body, `${LINK_PAGE}: ${name}`);
    const getAt = body.indexOf('if (req.method === "GET") {');
    assert.ok(getAt > 0, `${name}: GET is answered on its own branch`);
    const get = blockAt(body, getAt);
    assert.match(get, getAnswer, `${name}: what GET answers`);
    assert.match(get, /return;\s*\}$/, `${name}: the GET branch returns`);
    assert.doesNotMatch(
      body.slice(0, getAt) + get,
      /\bwrite\(|\.act\(/,
      `${name}: nothing writes up to GET's answer`,
    );
    const notPostAt = body.search(/if \(req\.method !== "POST"\) \{\s*resp\.statusCode = 405;/);
    assert.ok(notPostAt > getAt, `${name}: every method but GET and POST (HEAD too) is a 405`);
    const notPost = blockAt(body, notPostAt);
    assert.match(notPost, /return;\s*\}$/, `${name}: the 405 branch returns`);
    const writes = [...body.matchAll(/\bwrite\(/g)];
    assert.equal(writes.length, 1, `${name}: one write`);
    assert.ok(
      writes[0].index > notPostAt + notPost.length,
      `${name}: the write comes after the 405 branch`,
    );
  }
  const fragment = blankComments(
    readFileSync(join(repo, "services/platform/service-kit/fragment-link.ts"), "utf8"),
  );
  assert.match(
    functionBody(fragment, "fragmentForm"),
    /<form method="post">/,
    "the GET page's form posts",
  );

  for (const [key, [kind]] of Object.entries(PUBLIC_GET)) {
    if (kind !== "POST_ONLY") continue;
    assert.ok(
      key.startsWith("* "),
      `${key}: a POST_ONLY link answers GET and POST on one raw route`,
    );
    const path = key.slice(2);
    const file = found.get(key);
    const src = blankComments(readFileSync(join(repo, file), "utf8"));
    assert.match(
      src,
      /from\s+"(?:#lib|(?:\.\.\/)+(?:platform\/)?service-kit)\/link-page"/,
      `${key}: ${file} uses ${LINK_PAGE}`,
    );
    const handler = rawHandlerOf(src, path);
    assert.ok(handler !== null, `${key}: raw route not found in ${file}`);
    const legacy = path.endsWith("/:token");
    const m =
      /^\(req, resp\) => (serveLinkPage|serveLegacyLinkPage)\(req, resp, ([A-Z][A-Z0-9_]*)\)$/.exec(
        handler,
      );
    assert.ok(m, `${key}: the handler only hands the request to ${LINK_PAGE} (got \`${handler}\`)`);
    assert.equal(m[1], legacy ? "serveLegacyLinkPage" : "serveLinkPage", key);
    assert.doesNotMatch(
      src,
      new RegExp(`\\b${m[2]}\\.act\\(`),
      `${key}: ${m[2]}.act is called only by ${LINK_PAGE}`,
    );
    const page = blockAt(src, src.search(new RegExp(`const ${m[2]}\\s*:\\s*LinkPage\\s*=\\s*\\{`)));
    const pagePath = literalString(topLevelProps(page.slice(1, -1)).props.get("path"));
    assert.equal(
      pagePath,
      legacy ? path.slice(0, -"/:token".length) : path,
      `${key}: ${m[2]}.path`,
    );
  }
});

test("the DEV endpoints are refused outside local development and tests", () => {
  for (const [key, [kind]] of Object.entries(PUBLIC_GET)) {
    if (kind !== "DEV") continue;
    const src = readFileSync(join(repo, found.get(key)), "utf8");
    const at = src.indexOf(`path: "${key.split(" ")[1]}"`);
    assert.match(
      src.slice(at, at + 400),
      /if \(!(?:(?:devSignInAllowed|openDevSeedAllowed)\(appMeta\(\)\.environment\)|openDevSeedHere\(\))\)\s*throw/,
      key,
    );
  }
});

test("the TEST_ENV endpoints check the environment and Cloudflare Access first", () => {
  for (const [key, [kind]] of Object.entries(PUBLIC_GET)) {
    if (kind !== "TEST_ENV") continue;
    const src = readFileSync(join(repo, found.get(key)), "utf8");
    const at = src.indexOf(`path: "${key.split(" ")[1]}"`);
    assert.match(
      src.slice(at, at + 600),
      /const (\w+) = await testEnvOnly\(appMeta\(\)\.environment, requestAccessJwt\(\)\);\s*if \(!\1\) throw coded\.notFound\(/,
      key,
    );
  }
});

test("the Better Auth mount runs the one-time-link guard first", () => {
  const file = found.get("* /auth/*path");
  const src = blankComments(readFileSync(join(repo, file), "utf8"));
  const handler = rawHandlerOf(src, "/auth/*path");
  assert.ok(handler, `the /auth/*path route in ${file}`);
  // The route may hand the request to a named function (serveAuthMount since 29 Nov): judge that function.
  const named = /^(?:async\s+)?\(req, resp\)\s*=>\s*([A-Za-z_$][\w$]*)\(req, resp\)$/.exec(handler);
  const body = named ? functionBody(src, named[1]) : handler.slice(handler.indexOf("{"));
  assert.ok(body, `${file}: the mount's body (${named?.[1] ?? "inline"})`);
  assert.match(
    body,
    /^\{\s*if \(\s*await handleOneTimeLink\([\s\S]*?\)\s*\)\s*return;/,
    "handleOneTimeLink is the mount's first step, and a handled link returns",
  );
  const guard = body.indexOf("handleOneTimeLink(");
  const betterAuth = body.indexOf("toNodeHandler(");
  assert.ok(betterAuth > guard, "handleOneTimeLink runs before Better Auth's handler");
});
