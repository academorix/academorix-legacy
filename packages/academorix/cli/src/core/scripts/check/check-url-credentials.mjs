#!/usr/bin/env node
// No code, token or secret in a URL path or query, ever (ACA-2952, CTO 1 Dec 2026;
// apps/academorix/docs/src/internal/standards/security.md "Credentials never ride in a URL").
//
//   node packages/academorix/cli/src/core/scripts/check/check-url-credentials.mjs [--root <dir>] [--list] [--json]
//
// Lists every place in the routes and URL builders that names a credential in a URL path or query,
// and fails on any that packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json does not list with a reason:
//
//   route-param    a path parameter in a string: "/i/:code", `/feeds/:feedId/:token.ics`, "/x/*key"
//                  (console and oversight routes, Workers, Encore api({ path }), URL builders);
//   route-segment  a file-system route segment: app/join/[token]/page.tsx, app/s/[token].tsx,
//                  [...key], [[...code]] (Next.js and Expo Router);
//   query-key      a query key: "?token=", `&code=${…}`, searchParams.get("token") / .set / .append /
//                  .has / .getAll / .delete, query.token, and an Encore `token?: Query<string>` field.
//
// A credential name is code, token, secret, key, otp, pin, password or signature, alone or as the last
// word of a longer name (inviteToken, api_key, reset-code); `monkey`, `zipcode` and `keyId` are not.
// A link carries a credential in the FRAGMENT (`#token=…`) and the page POSTs it to an exchange
// (packages/academorix/domain/src/core/site/link-credentials.ts); the fragment form is never flagged.
//
// The allow-list holds the reviewed uses that stay (a public id, a config key, a protocol-bound
// callback, the one redirect an old link gets), each with its class and reason. An entry is
// { file, kind, name, count, class, reason }: `count` is how many such sites the file may hold, so a
// second `?token=` in a listed file fails too. The CTO's rulings (1 Dec 2026) add three fields: a
// `by-design` entry names its `ruling` (the file's `rulings` hold each reason), a `capability` entry
// names its `route` in capability-urls.mjs (whose test proves the five conditions), and a legacy read
// that ends says `removeAfter` (printed as overdue after that date, never failed). An entry that no longer matches is reported (stale),
// never failed, so a fix elsewhere never breaks the gate; delete it in the change that removed it.
//
// Tests (*.test.*, *.spec.*, __tests__), fixtures, generated code and this script are skipped. Exit 0
// when every site is listed, 1 otherwise. The repository run is part of `pnpm ci:scripts:test`
// (check-url-credentials.test.mjs), so the existing CI gate runs it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { CAPABILITY_ROUTE_IDS } from "./capability-urls.mjs";

/** The credential words (CTO 1 Dec). Written out; the allow-list and the docs name the same list. */
export const CREDENTIAL_WORDS = [
  "code",
  "token",
  "secret",
  "key",
  "otp",
  "pin",
  "password",
  "signature",
];

/** The kinds of site the check reports. */
export const KINDS = ["route-param", "route-segment", "query-key"];

/** The allow-list classes (apps/academorix/docs/src/internal/security/url-credentials-audit-2026-12-01.md). */
export const CLASSES = {
  P: "opaque public id or config key: worthless without a session, or public by design",
  S: "signed, short-lived storage or upload capability, never a page address",
  X: "protocol-bound value that is not a page address of ours (an otpauth key URI read from a response body, a provider's handshake, a form body, an inbound webhook); reviewed",
  "by-design":
    "CTO ruling (1 Dec 2026): stays in the URL by design; the entry names its ruling (`ruling`), whose reason is in the allow-list's `rulings`",
  capability:
    "CTO ruling (1 Dec 2026): a capability URL that stays in the path; the entry names its route (`route`) in packages/academorix/cli/src/core/scripts/check/capability-urls.mjs, whose test proves it unguessable (128+ random bits), expiring, revocable, no-referrer and noindex",
  C2: "low-impact credential the CTO has not ruled on yet (move or keep)",
  outbound:
    "a request our server sends to a provider's API, whose URL the provider defines; never a page address of ours",
  native:
    "an in-app screen param of the native app (Expo Router) that never becomes a web address; analytics send the bare path and error reports scrub navigation",
  guard:
    "names the path only to protect it (no-referrer / no-store headers, a validator, a scrubber); adds no route and builds no link",
  preview: "sample data in an email template's preview props; never sent to anyone",
  legacy:
    "reads an OLD link only to redirect it once to the fragment form (no-store, no-referrer), or to read a value the server must keep accepting from installed apps",
  open: "a credential still in a URL, named open work of ACA-2952 (moves next; never a reason to add a new one)",
};

/** Folders scanned: the console, web, sites, mobile and oversight routes and Workers, the services
 * and the shared URL builders (domain, emails). */
export const SCAN = [
  "apps/academorix/console/src",
  "apps/academorix/landing/src/app",
  "apps/academorix/landing/src/components",
  "apps/academorix/landing/src/constants",
  "apps/academorix/landing/src/functions",
  "apps/academorix/landing/src/types",
  "apps/academorix/landing/middleware.ts",
  "apps/sites/sites/src/app",
  "apps/sites/sites/src/components",
  "apps/sites/sites/src/functions",
  "apps/sites/sites/src/constants",
  "apps/sites/sites/src/types",
  "apps/sites/sites/next.config.mjs",
  "apps/academorix/landing/next.config.mjs",
  "apps/academorix/mobile/src/app",
  "apps/academorix/mobile/src/functions",
  "apps/academorix/mobile/src/constants",
  "apps/academorix/mobile/src/types",
  "apps/academorix/mobile/src/hooks",
  "apps/oversight/oversight/src",
  "workers/platform/edge/src",
  "services",
  "packages/academorix/domain/src",
  "packages/academorix/emails/src",
];

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".turbo",
  ".encore",
  "encore.gen",
  "__tests__",
  "__mocks__",
  "__fixtures__",
  "fixtures",
  "fixture",
  "target",
  "coverage",
]);
const CODE = /\.(?:[cm]?[jt]sx?)$/;
const TEST = /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/;
const ROUTE_DIRS = [
  "apps/academorix/landing/src/app",
  "apps/sites/sites/src/app",
  "apps/academorix/mobile/src/app",
  "apps/academorix/console/src/routes",
  "apps/oversight/oversight/src/routes",
];

/** "key" ends many harmless names (sportKey, cacheKey, sortKey): as the last word of a longer name it
 * counts only after one of these words (apiKey, access_key, signingKey, publishableKey). */
const KEY_HEADS =
  /(?:api|access|secret|private|signing|session|auth|licen[cs]e|encryption|master|publishable|client|share|invite|link)$/i;

/** True when `name` is a credential word alone or the last word of a longer name. */
export function isCredentialName(name) {
  if (!name) return false;
  const lower = name.toLowerCase();
  for (const w of CREDENTIAL_WORDS) {
    if (lower === w) return true;
    if (!lower.endsWith(w)) continue;
    const head = name.slice(0, name.length - w.length);
    const first = name[name.length - w.length];
    // inviteToken (camel), invite_token, invite-token, INVITE_TOKEN; never monkey or zipcode.
    const word = /[_-]$/.test(head) || (first === first.toUpperCase() && /[a-z0-9]$/.test(head));
    if (!word) continue;
    if (w === "key" && !KEY_HEADS.test(head.replace(/[_-]$/, ""))) continue;
    return true;
  }
  return false;
}

const ID = "[A-Za-z_][A-Za-z0-9_]*";
/** `/:name` and `/*name` path parameters (Express / React Router / Encore). */
const ROUTE_PARAM = new RegExp(`/[:*](${ID})`, "g");
/** `?name=` and `&name=` in a string or template. */
const QUERY_IN_STRING = new RegExp(`[?&](${ID})=`, "g");
/** searchParams.get("name"), params.set('name', …), url.searchParams.append(`name`, …). */
const SEARCH_PARAMS = new RegExp(
  `\\b(?:searchParams|params|query|search|qs|sp|usp)\\s*\\??\\.\\s*(?:get|getAll|set|append|has|delete)\\s*\\(\\s*["'\`](${ID})["'\`]`,
  "g",
);
/** query.token, req.query.token, url.query?.token, (await searchParams).token (Next.js page props) */
const QUERY_PROP = new RegExp(`\\b(?:query|searchParams)\\)?\\s*\\??\\.\\s*(${ID})\\b`, "g");
/** Expo Router: useLocalSearchParams<{ token?: string }>() and useGlobalSearchParams<…>(). */
const EXPO_PARAMS = /\buse(?:Local|Global)SearchParams\s*<\s*\{([^}]*)\}/g;
/** Encore request fields: token?: Query<string> */
const ENCORE_QUERY = new RegExp(`\\b(${ID})\\??\\s*:\\s*Query\\s*<`, "g");
/** A `/*` that opens a comment, not a wildcard parameter. */
const COMMENT_OPEN = /\/\*[*\s!]/;
/** Encore cache keyspaces (`keyPattern: "x/:bucket/:key"`) are storage keys, never a URL. */
const NOT_A_URL = /\bkeyPattern\s*:/;

/** True when `index` sits in a comment: a line comment, or a line of a block comment (` * …`). */
function inComment(text, index) {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const before = text.slice(start, index);
  const trimmed = before.trimStart();
  if (trimmed.startsWith("*") || trimmed.startsWith("/*")) return true;
  // `//` outside a string on this line (a URL's `https://` has a colon before it).
  return /(?:^|[^:"'`\w])\/\//.test(before);
}

const lineText = (text, index) => {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end < 0 ? text.length : end);
};

const lineAt = (text, index) => {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

/** The credential sites in one file's text: [{ line, kind, name }]. */
export function sitesInText(text) {
  const sites = [];
  const seen = new Set();
  const add = (index, kind, name) => {
    if (!isCredentialName(name)) return;
    if (inComment(text, index) || NOT_A_URL.test(lineText(text, index))) return;
    const line = lineAt(text, index);
    const k = `${line}\0${kind}\0${name}`;
    if (seen.has(k)) return;
    seen.add(k);
    sites.push({ line, kind, name });
  };
  for (const m of text.matchAll(ROUTE_PARAM)) {
    if (m[0][1] === "*" && COMMENT_OPEN.test(text.slice(m.index, m.index + 3))) continue;
    // A URL such as https://host:443 never reaches here (`/:` needs a slash before the colon).
    add(m.index, "route-param", m[1]);
  }
  for (const re of [QUERY_IN_STRING, SEARCH_PARAMS, QUERY_PROP, ENCORE_QUERY])
    for (const m of text.matchAll(re)) add(m.index, "query-key", m[1]);
  for (const m of text.matchAll(EXPO_PARAMS))
    for (const f of m[1].matchAll(new RegExp(`(${ID})\\??\\s*:`, "g")))
      add(m.index, "query-key", f[1]);
  return sites.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind));
}

/** The dynamic route segments a file's path holds under a route folder: [{ kind, name }]. */
export function segmentsInPath(path) {
  const posix = path.split(sep).join("/");
  if (!ROUTE_DIRS.some((d) => posix.startsWith(`${d}/`))) return [];
  const out = [];
  for (const m of posix.matchAll(/\[\[?(?:\.\.\.)?([A-Za-z_][A-Za-z0-9_-]*)\]?\]/g))
    if (isCredentialName(m[1])) out.push({ kind: "route-segment", name: m[1] });
  return out;
}

function* walk(root, path) {
  const full = join(root, path);
  if (!existsSync(full)) return;
  const st = statSync(full);
  if (st.isFile()) {
    yield path;
    return;
  }
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".well-known") continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(root, join(path, entry.name));
    } else if (entry.isFile()) yield join(path, entry.name);
  }
}

const SELF = new Set(["packages/academorix/cli/src/core/scripts/check/check-url-credentials.mjs"]);

/** Every credential site under `root`: [{ file, line, kind, name }], file relative and posix. */
export function scan(root, folders = SCAN) {
  const sites = [];
  const segmentFiles = new Set();
  for (const folder of folders)
    for (const rel of walk(root, folder)) {
      const file = rel.split(sep).join("/");
      if (!CODE.test(file) || TEST.test(file) || SELF.has(file)) continue;
      if (file.endsWith(".d.ts") || /\/(?:gen|generated)\//.test(file)) continue;
      for (const s of segmentsInPath(file)) {
        // One site per route folder: page.tsx, layout.tsx and route.ts under [token]/ are one route.
        const dir = file.slice(0, file.lastIndexOf(`[${s.name}]`) + s.name.length + 2);
        const key = `${dir}\0${s.name}`;
        if (segmentFiles.has(key)) continue;
        segmentFiles.add(key);
        sites.push({ file: dir, line: 0, ...s });
      }
      const text = readFileSync(join(root, rel), "utf8");
      for (const s of sitesInText(text)) sites.push({ file, ...s });
    }
  return sites;
}

/** A `removeAfter` whose date is set when the app is released (F12, CTO 1 Dec 2026). */
export const REMOVE_AFTER_PENDING = "<app release date + 30d>";

/**
 * Reads and validates the allow-list. Throws on a malformed entry. An entry of class `by-design`
 * names its `ruling` (a key of the file's `rulings`), one of class `capability` names its `route`
 * (packages/academorix/cli/src/core/scripts/check/capability-urls.mjs), and a legacy entry with an end date says `removeAfter`: a
 * YYYY-MM-DD date, or REMOVE_AFTER_PENDING until the release sets it.
 */
export function readAllowList(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const entries = Array.isArray(data) ? data : data.entries;
  if (!Array.isArray(entries)) throw new Error(`${path}: no "entries" array`);
  const rulings = (!Array.isArray(data) && data.rulings) || {};
  for (const [key, r] of Object.entries(rulings))
    if (typeof r?.reason !== "string" || r.reason.trim().length < 12)
      throw new Error(`${path} ruling "${key}": "reason" must say why it stays in the URL`);
  const keys = new Set();
  entries.forEach((e, i) => {
    const at = `${path} entry ${i} (${e?.file ?? "?"})`;
    if (typeof e?.file !== "string" || !e.file) throw new Error(`${at}: "file" is required`);
    if (!KINDS.includes(e.kind))
      throw new Error(`${at}: "kind" must be one of ${KINDS.join(", ")}`);
    if (typeof e.name !== "string" || !isCredentialName(e.name))
      throw new Error(`${at}: "name" must be a credential name the check reports`);
    if (!Number.isInteger(e.count) || e.count < 1)
      throw new Error(`${at}: "count" must be a whole number of sites, at least 1`);
    if (!Object.hasOwn(CLASSES, e.class))
      throw new Error(`${at}: "class" must be one of ${Object.keys(CLASSES).join(", ")}`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 12)
      throw new Error(`${at}: "reason" must say why this use is not a credential leak`);
    if (e.class === "by-design" && !Object.hasOwn(rulings, e.ruling))
      throw new Error(`${at}: a by-design entry names its "ruling" (a key of "rulings")`);
    if (e.class === "capability" && !CAPABILITY_ROUTE_IDS.includes(e.route))
      throw new Error(
        `${at}: a capability entry names its "route" (${CAPABILITY_ROUTE_IDS.join(", ")})`,
      );
    if (
      e.removeAfter !== undefined &&
      e.removeAfter !== REMOVE_AFTER_PENDING &&
      !/^\d{4}-\d{2}-\d{2}$/.test(e.removeAfter)
    )
      throw new Error(`${at}: "removeAfter" is a YYYY-MM-DD date or "${REMOVE_AFTER_PENDING}"`);
    const key = `${e.file}\0${e.kind}\0${e.name}`;
    if (keys.has(key)) throw new Error(`${at}: listed twice (${e.kind} ${e.name})`);
    keys.add(key);
  });
  return entries;
}

/** The entries whose `removeAfter` date has passed on `today` (YYYY-MM-DD): printed, never failed. */
export function overdueEntries(entries, today = new Date().toISOString().slice(0, 10)) {
  return entries.filter(
    (e) =>
      typeof e.removeAfter === "string" && /^\d{4}-/.test(e.removeAfter) && e.removeAfter < today,
  );
}

/** Splits the sites into listed and unlisted, and names the stale entries. */
export function compare(sites, entries) {
  const groups = new Map();
  for (const s of sites) {
    const key = `${s.file}\0${s.kind}\0${s.name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const allowed = new Map(entries.map((e) => [`${e.file}\0${e.kind}\0${e.name}`, e]));
  const unlisted = [];
  const over = [];
  for (const [key, group] of groups) {
    const entry = allowed.get(key);
    if (!entry) unlisted.push(...group);
    else if (group.length > entry.count) over.push({ entry, sites: group });
  }
  const stale = entries.filter((e) => {
    const group = groups.get(`${e.file}\0${e.kind}\0${e.name}`);
    return !group || group.length < e.count;
  });
  return { unlisted, over, stale };
}

const where = (s) => (s.line ? `${s.file}:${s.line}` : s.file);

export function main(argv = process.argv.slice(2), log = console.log, err = console.error) {
  const here = dirname(fileURLToPath(import.meta.url));
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: "string", default: resolve(here, "..", "..", "..", "..", "..", "..", "..") },
      allow: { type: "string" },
      list: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const root = resolve(values.root);
  const allowPath =
    values.allow ??
    join(root, "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json");
  const sites = scan(root);
  if (values.json) {
    log(JSON.stringify(sites, null, 2));
    return 0;
  }
  if (values.list) for (const s of sites) log(`${where(s)}  ${s.kind}  ${s.name}`);
  const entries = existsSync(allowPath) ? readAllowList(allowPath) : [];
  const { unlisted, over, stale } = compare(sites, entries);
  for (const e of stale)
    log(`stale allow-list entry (delete it): ${e.file} ${e.kind} ${e.name} (count ${e.count})`);
  for (const e of overdueEntries(entries))
    log(
      `overdue allow-list entry (remove the legacy read, then the entry): ${e.file} ${e.kind} ${e.name} (remove after ${e.removeAfter})`,
    );
  if (unlisted.length === 0 && over.length === 0) {
    log(`url-credentials: ${sites.length} sites, every one listed with a reason.`);
    return 0;
  }
  err(
    "No code, token or secret in a URL path or query (apps/academorix/docs/src/internal/standards/security.md):",
  );
  for (const s of unlisted) err(`  ${where(s)}  ${s.kind} "${s.name}"`);
  for (const { entry, sites: group } of over)
    err(
      `  ${entry.file}  ${entry.kind} "${entry.name}": ${group.length} sites, the allow-list says ${entry.count} (${group.map((s) => s.line).join(", ")})`,
    );
  err(
    "Carry the value in the fragment (#token=…) and POST it to an exchange (fragmentLink / takeFragmentCredentials in @academorix/domain link-credentials). Only a reviewed non-credential use goes in packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json, with its class and reason.",
  );
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main());
