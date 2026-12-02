#!/usr/bin/env node
// A credential in a request or response means `sensitive: true` (ACA-2952, CTO 1 Dec 2026;
// apps/academorix/docs/src/internal/standards/security.md "A credential on the wire means a sensitive endpoint").
//
//   node packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs [--root <dir>] [--inventory <file>]
//        [--allow <file>] [--policy <file>] [--only fields,exposed,token-paths,actor-labels]
//        [--list] [--json]
//
// Four checks (`--only` picks some; the repository run, with no `--inventory`, runs all four; a
// run with `--inventory`, a planted inventory, runs `fields` unless `--only` says otherwise):
//   fields       a credential-shaped or bank-shaped field means `sensitive: true` (below).
//   exposed      T1, sensitive by default (ACA-2952 trace leak lane 1, CTO 1 Dec 2026): Encore's
//                TypeScript runtime records EVERY request header (Authorization, Cookie), every
//                response header (Set-Cookie) and the payload of an endpoint that is not
//                `sensitive`, so every exposed endpoint (typed, raw or streaming) says
//                `sensitive: true` unless packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json lists it under
//                `public`. The `public` list is EMPTY (CTO 1 Dec 2026, trace leak f1c: the health
//                probes, the OAuth jwks / metadata and the two /.well-known documents turned
//                sensitive, because a signed-in browser sends the cross-subdomain session cookie
//                to every endpoint on the API host). A new entry needs a `proof`
//                ({ host, evidence }: the endpoint is served only on a host no browser cookie is
//                scoped to, PUBLIC_PROOF_REFUSED_HOSTS never; a bare `reason` is not proof), and
//                is refused when its endpoint has `auth: true` (it receives Authorization or the
//                cookie by definition), holds a credential-shaped field or a token-named path
//                segment. The inventory is
//                cross-checked against the source: a file with more `expose: true` declarations
//                than the inventory has exposed endpoints from it (an alias import, a declaration
//                the inventory parser missed) fails, so nothing exposed escapes the check. So
//                does an endpoint whose options the inventory cannot read, and (when `encore gen
//                wrappers` has run) one Encore's own entrypoint exposes, or reads with another
//                `auth`, than the inventory does (ACA-2952 f1v).
//   token-paths  T2: Encore records the URL path even on a sensitive endpoint, so no path segment
//                may carry a bearer value. A path parameter is token-named when one word of its
//                name is a strong word (TOKEN_PATH_STRONG_WORDS: token, secret, signature, otp…) or
//                its last word is a weak word (TOKEN_PATH_WEAK_WORDS: code, key, pin, ticket; so
//                codeId and keyId do not fire), read without regard to case and inside one
//                run-together word too (`:apikey`, `:accesstoken`, `:urlsig`; trace leak f2). Every
//                wildcard (`*path`) counts as well: it takes the rest of the URL whatever it is
//                named. Every endpoint (exposed or internal) is read. Such a segment fails unless
//                `tokenPaths.reviewed` names it as not a credential (a weak word or a wildcard:
//                a `:key` that is a setting's name, `/auth/*path`), or `tokenPaths.legacy` lists it
//                as an old path form kept for a dated window (legacyProblem; past `removeAfter`
//                the check fails). `tokenPaths.baseline` (the F3 paths of 1 Dec 2026) is EMPTY
//                since f2 and TOKEN_PATH_BASELINE_MAX is 0.
//                The QUERY of a sensitive endpoint is where a GET-only credential goes (a calendar
//                feed, an upload URL, a provider webhook, the List-Unsubscribe one-click): Encore
//                1.58.8 records `rpc.path` = `uri.path()` (api/endpoint.rs:724, no query) and
//                writes '<redacted>' for the payload of a sensitive endpoint (trace/protocol.rs:228,
//                :262); `path_and_query` is never written to a trace.
//   actor-labels AuthData carries ids only, and Encore writes a server-built one (lib/synthetic-auth.ts
//                `authAs`, an `actorLabel`) into x-encore-meta-authdata and every trace of its calls:
//                its label is a fixed server actor name (a string literal, an UPPER_SNAKE constant,
//                `<x>.system ?? "<literal>"`), never an expression that may hold a person's name,
//                except in the demo / dev seeds `actorLabels.fixtures` names (fixture people).
//
// Encore keeps an endpoint's request and response in its traces unless the endpoint says
// `sensitive: true`. So every Encore endpoint whose request OR response holds a credential-shaped
// field must say it, or the token, code, password or secret lands in a trace. This check reads the
// endpoint inventory (apps/e2e/src/__tests__/api/inventory.json: every `api(...)`, its `sensitive` flag, its
// request fields and its response schema, written by packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs and kept fresh
// by `pnpm api:inventory --check` in packages/academorix/cli/src/core/scripts/ci/full-checks.sh), walks every request field and
// every response field at any depth, and fails on an endpoint that holds a credential-shaped field,
// is not `sensitive`, and is not covered by packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json.
//
// A field is credential-shaped when
//   - one word of its name is a credential word (CREDENTIAL_WORDS, or its plural): the name is split
//     into words at camelCase humps, digits-to-letters and `_` / `-`, so inviteToken, api_key,
//     backupCodes and setCookie fire, and postcode, keyboard, pinned, spinner and secretary do not;
//     or its last word is `access` (TRAILING_CREDENTIAL_WORDS: siteAccess, a password-mode site's
//     signed access value), while accessEndsAt does not fire;
//   - and its type can carry a secret: a free string (or an array of them). A boolean (hasPassword),
//     a number (inputTokens), a string enum (code: "not_found" | "expired") or a date-time never
//     holds a credential, so they never fire.
//
// A bank field counts the same way (ACA-2952 s2; AGENTS.md PII "Staff bank details": full bank
// values never leave the fixture except inside the audited bank CSV / WPS SIF exports). A field is
// bank-shaped when one word of its name is a bank word (BANK_WORDS: iban, bic, swift, routing, wps,
// mol) or two of its words make a bank phrase (BANK_PHRASES: accountNumber, accountHolder), and no
// word says it is masked (MASKED_WORDS: ibanMasked, wpsPersonIdMasked never fire). So iban,
// routingCode, wpsPersonId, molId and wpsEmployerRoutingCode fire, and a bank field is never
// allow-listed as "not a credential": its endpoint says `sensitive: true`.
//
// A short-lived bearer link counts the same way (ACA-3002 item 1; security.md "A short-lived bearer
// link is a sensitive endpoint"). A link that is live for a few minutes is a bearer credential while
// it lives: whoever holds it can upload, download, pay, authorise or sign in. A field is link-shaped
// when two of its words in a row make a bearer-link phrase (BEARER_LINK_PHRASES: uploadUrl, startUrl,
// checkoutUrl, authorizeUrl, launchUrl, signedUrl ...), so a new one is caught by name. A link under a
// bare `url` is not name-shaped, so the endpoints that answer one are listed by hand in `bearerLinks`
// (the signed file links, the Stripe portal and connect links, the erasure confirmation link): each
// must be `sensitive: true`, and a bearer link is never allow-listed as "not a credential".
//
// The allow-list names the reviewed non-credentials, each with a reason:
//   fields     { "<field path suffix>": "<reason>" }: a field that is never a credential anywhere
//              in the API (idempotencyKey, sportKey, errors[].code). It matches a field whose path
//              is the suffix or ends with "." + the suffix, on either side: so the bare `key` rule
//              covers a field named exactly `key` (settings[].key), never apiKey or streamKey.
//   endpoints  [{ endpoint: "<METHOD> <path>", field: "request:<path>" | "response:<path>",
//              reason }]: one field of one endpoint (a public code that is the public face by design).
//   reviewed   [{ endpoint: "<METHOD> <path>", reason }]: an endpoint read by hand and left
//              non-sensitive because nothing on its wire is a credential (the step-up code sender:
//              the code goes by email only). It changes no verdict; it records the review, and goes
//              stale when the endpoint is gone or turns sensitive.
//   bearerLinks [{ endpoint: "<METHOD> <path>", where: "<field or source of the link>", reason }]: an
//              endpoint that answers or takes a short-lived bearer link under a name this check cannot
//              read (a bare `url`, or a raw endpoint's query). It FAILS unless the endpoint is
//              `sensitive: true`; it goes stale when the endpoint is gone.
// An entry that matches nothing is reported as stale (delete it), never failed, so a fix elsewhere
// never breaks the gate.
//
// A raw endpoint has no typed fields in the inventory, but its path parameters are read as request
// fields (`PUT /file-uploads/:token` fires). A credential a raw or streaming endpoint reads from a
// header, the query or the body is out of this check's reach: such an endpoint says
// `sensitive: true` by hand (the WhatsApp verify token, the calendar channel token, the site access
// header, the OAuth client registration's secret). A credential carried
// in a whole URL field (a `url` holding a token) is not name-shaped either; such endpoints (the pay
// link and live scoreboard link creators) say `sensitive: true` by hand too.
//
// The endpoints fix/no-secrets-in-urls (u5) moved a token from the path into the body (and the
// legacy path forms kept during the deploy window) are request-body credentials this check covers:
// each holds `request:token`. Their own test (packages/academorix/cli/__tests__/ci/credential-body-sensitive.test.mjs) is
// folded into sensitive-credential-fields.test.mjs (ACA-2952 fold-in): every assertion it made is a
// case there ("the u5 moved-token endpoints"), and the file is gone.
//
// The two meanings of `sensitive` (ACA-3002 item 3). `meta.sensitive` in a service declaration, as
// services/endpoints.json carries it under the key `specialCategory`, means special-category data:
// the client never keeps the read (gcTime 0) and the endpoint is no AI tool. Encore's
// `api({ sensitive: true })` means the request and response stay out of traces. The names collided,
// so the registry key was renamed (CTO, 1 Dec 2026): `sensitive` is Encore's word only, and it is
// never a key in services/endpoints.json (registrySensitiveKeys fails on one). The rule is one way
// and written down: an endpoint the registry calls `specialCategory` is also `sensitive: true` in
// Encore (a child's medical card must not land in a trace because its flag lives in another file).
// The check reads services/endpoints.json beside the inventory and fails on a `specialCategory`
// endpoint the inventory does not mark sensitive (specialCategoryDisagreements).
//
// Exit 0 when every credential-shaped field is on a sensitive endpoint or allow-listed and every
// bank-shaped or link-shaped field and every listed bearer link is on a sensitive endpoint, 1 otherwise.
// The repository run is part of `pnpm ci:scripts:test` (sensitive-credential-fields.test.mjs), so
// the existing CI gate (ci.yml) runs it.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/**
 * The credential words (CTO 1 Dec: token, password, secret, code, otp, pin, key, signature), plus
 * the words this API also uses for a bearer value: credential (the camera credential), cookie and
 * setCookie, authorization (a bearer header), ticket (a live-view ticket, a merge ticket) and
 * passcode. Written out; apps/academorix/docs/src/internal/standards/security.md names the same list.
 */
export const CREDENTIAL_WORDS = [
  "token",
  "password",
  "secret",
  "code",
  "otp",
  "pin",
  "key",
  "signature",
  "credential",
  "cookie",
  "authorization",
  "ticket",
  "passcode",
];

const WORDS = new Set(CREDENTIAL_WORDS);

/**
 * Words that make a credential only as the LAST word of a longer name: siteAccess (the signed access
 * value a password-mode site's visitor sends in X-Site-Access) fires; accessEndsAt and access do not.
 */
export const TRAILING_CREDENTIAL_WORDS = ["access"];

/** The lower-case words of a field name: inviteToken → invite, token; api_key → api, key. */
export function nameWords(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([0-9])([A-Za-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

/** True when one word of `name` is a credential word or its plural (backupCodes, keys). */
export function isCredentialName(name) {
  const words = nameWords(name);
  return (
    words.some((w) => WORDS.has(w) || (w.endsWith("s") && WORDS.has(w.slice(0, -1)))) ||
    (words.length > 1 && TRAILING_CREDENTIAL_WORDS.includes(words[words.length - 1]))
  );
}

/**
 * The bank words (CTO 1 Dec, ACA-2952 s2): a word of the name that makes it a bank field. iban (the
 * account), bic / swift (the bank's code), routing (a routing code), wps (the UAE Wage Protection
 * System ids: employer id, routing code, person id) and mol (the Ministry of Labour personal
 * number). Written out; apps/academorix/docs/src/internal/standards/security.md names the same list.
 */
export const BANK_WORDS = ["iban", "bic", "swift", "routing", "wps", "mol"];

/** Two words that make a bank field together: accountNumber, bankAccountHolder. */
export const BANK_PHRASES = [
  ["account", "number"],
  ["account", "holder"],
];

/** A word that says the value is masked ("AE07 •••• 3456"), so the name is not a full bank value. */
export const MASKED_WORDS = ["masked"];

const BANK = new Set(BANK_WORDS);

/**
 * True when `name` is a full bank field: one word is a bank word (or its plural), or two words in a
 * row make a bank phrase, and no word says the value is masked (ibanMasked does not fire).
 */
export function isBankName(name) {
  const words = nameWords(name);
  if (words.some((w) => MASKED_WORDS.includes(w))) return false;
  return (
    words.some((w) => BANK.has(w) || (w.endsWith("s") && BANK.has(w.slice(0, -1)))) ||
    BANK_PHRASES.some(([a, b]) =>
      words.some((w, i) => w === a && (words[i + 1] === b || words[i + 1] === `${b}s`)),
    )
  );
}

/**
 * Two words that make a short-lived bearer link together (ACA-3002): the URL a client opens or PUTs
 * to once (uploadUrl, startUrl, checkoutUrl, authorizeUrl, launchUrl, signedUrl, downloadUrl,
 * confirmationUrl) and the OAuth link. Written out; security.md names the same list.
 */
export const BEARER_LINK_PHRASES = [
  ["upload", "url"],
  ["download", "url"],
  ["signed", "url"],
  ["start", "url"],
  ["checkout", "url"],
  ["authorize", "url"],
  ["launch", "url"],
  ["confirmation", "url"],
  ["oauth", "url"],
  ["oauth", "link"],
];

/** True when two words in a row of `name` make a bearer-link phrase (uploadUrl, startUrl). */
export function isBearerLinkName(name) {
  const words = nameWords(name);
  return BEARER_LINK_PHRASES.some(([a, b]) =>
    words.some((w, i) => w === a && (words[i + 1] === b || words[i + 1] === `${b}s`)),
  );
}

/**
 * True when a field named `name` must sit on a sensitive endpoint: a credential, a bank field or a
 * short-lived bearer link.
 */
export const isSensitiveName = (name) =>
  isCredentialName(name) || isBankName(name) || isBearerLinkName(name);

/**
 * True when a field of this inventory schema can carry a secret: a free string (not an enum, not a
 * date-time), an array of them, or a union with one.
 */
export function canCarrySecret(schema) {
  if (!schema || typeof schema !== "object") return false;
  if (schema.type === "string") return !schema.enum && !schema.format;
  if (schema.type === "array") return canCarrySecret(schema.items);
  if (Array.isArray(schema.anyOf)) return schema.anyOf.some(canCarrySecret);
  return false;
}

const MAX_DEPTH = 12;

/** Pushes the credential-shaped field paths under `schema` (prefixed by `path`) into `out`. */
function walk(schema, path, out, depth = 0) {
  if (!schema || typeof schema !== "object" || depth > MAX_DEPTH) return;
  if (schema.properties)
    for (const [name, sub] of Object.entries(schema.properties)) {
      const p = path ? `${path}.${name}` : name;
      if (isSensitiveName(name) && canCarrySecret(sub)) out.push(p);
      walk(sub, p, out, depth + 1);
    }
  if (schema.items) walk(schema.items, `${path}[]`, out, depth + 1);
  if (Array.isArray(schema.anyOf)) for (const s of schema.anyOf) walk(s, path, out, depth + 1);
  if (schema.additionalProperties) walk(schema.additionalProperties, `${path}{}`, out, depth + 1);
}

/** The endpoint's id in reports and in the allow-list: "<METHOD[,METHOD]> <path>". */
export const endpointId = (e) => `${[e.methods ?? []].flat().join(",")} ${e.path}`;

/**
 * The credential-shaped fields of one inventory endpoint: ["request:<path>", "response:<path>"].
 * Request fields are the endpoint's `fields` (body, query, path and header alike) and, for a raw
 * endpoint (no typed fields), its path parameters; the response is walked at every depth.
 */
export function credentialFields(endpoint) {
  const request = [];
  if (endpoint.raw)
    for (const p of endpoint.pathParams ?? []) if (isSensitiveName(p)) request.push(p);
  for (const f of endpoint.fields ?? []) {
    if (isSensitiveName(f.name) && canCarrySecret(f.schema)) request.push(f.name);
    walk(f.schema, f.name, request);
  }
  const response = [];
  walk(endpoint.response, "", response);
  return [
    ...[...new Set(request)].map((p) => `request:${p}`),
    ...[...new Set(response)].map((p) => `response:${p}`),
  ];
}

/** The last name of a field path: "response:payslips[].bank.routingCode" → routingCode. */
export const leafOf = (field) =>
  field
    .slice(field.indexOf(":") + 1)
    .split(".")
    .pop()
    .replace(/\[\]|\{\}/g, "");

/** True when the field rule `rule` (a path suffix) covers the field `field` ("request:a.b"). */
export function ruleCovers(rule, field) {
  const path = field.slice(field.indexOf(":") + 1);
  return path === rule || path.endsWith(`.${rule}`);
}

/**
 * Reads and validates the allow-list. Throws on a malformed entry: every reason says why (12+
 * characters), every field rule and endpoint field is credential-shaped (or it would never be
 * needed) and never bank-shaped (a bank field's endpoint says `sensitive: true`), an endpoint field
 * names its side, a reviewed endpoint is "<METHOD> <path>", and nothing is listed twice.
 */
export function readAllowList(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const fields = data.fields ?? {};
  const endpoints = data.endpoints ?? [];
  const reviewed = data.reviewed ?? [];
  const bearerLinks = data.bearerLinks ?? [];
  if (!Array.isArray(bearerLinks)) throw new Error(`${path}: "bearerLinks" is an array`);
  if (typeof fields !== "object" || Array.isArray(fields))
    throw new Error(`${path}: "fields" is an object of { "<field path suffix>": "<reason>" }`);
  if (!Array.isArray(endpoints)) throw new Error(`${path}: "endpoints" is an array`);
  if (!Array.isArray(reviewed)) throw new Error(`${path}: "reviewed" is an array`);
  for (const [rule, reason] of Object.entries(fields)) {
    const leaf = rule
      .split(".")
      .pop()
      .replace(/\[\]|\{\}/g, "");
    if (isBankName(leaf))
      throw new Error(
        `${path} field "${rule}": a bank field is never allow-listed; its endpoints say \`sensitive: true\``,
      );
    if (isBearerLinkName(leaf))
      throw new Error(
        `${path} field "${rule}": a bearer link is never allow-listed; its endpoints say \`sensitive: true\``,
      );
    if (!isCredentialName(leaf))
      throw new Error(`${path} field "${rule}": not credential-shaped, so it needs no entry`);
    if (typeof reason !== "string" || reason.trim().length < 12)
      throw new Error(`${path} field "${rule}": the reason must say why it is never a credential`);
  }
  const seen = new Set();
  endpoints.forEach((e, i) => {
    const at = `${path} endpoint ${i} (${e?.endpoint ?? "?"})`;
    if (typeof e?.endpoint !== "string" || !/^[A-Z*,]+ \/\S*$/.test(e.endpoint))
      throw new Error(`${at}: "endpoint" is "<METHOD> <path>", as the check prints it`);
    if (typeof e.field !== "string" || !/^(request|response):\S+$/.test(e.field))
      throw new Error(`${at}: "field" is "request:<path>" or "response:<path>"`);
    const leaf = e.field
      .split(".")
      .pop()
      .replace(/^(request|response):/, "")
      .replace(/\[\]|\{\}/g, "");
    if (isBankName(leaf))
      throw new Error(
        `${at}: a bank field is never allow-listed; the endpoint says \`sensitive: true\``,
      );
    if (isBearerLinkName(leaf))
      throw new Error(
        `${at}: a bearer link is never allow-listed; the endpoint says \`sensitive: true\``,
      );
    if (!isCredentialName(leaf))
      throw new Error(`${at}: "field" is not credential-shaped, so it needs no entry`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 12)
      throw new Error(`${at}: "reason" must say why this field is not a credential`);
    const key = `${e.endpoint}\0${e.field}`;
    if (seen.has(key)) throw new Error(`${at}: listed twice (${e.field})`);
    seen.add(key);
  });
  const seenReviewed = new Set();
  reviewed.forEach((e, i) => {
    const at = `${path} reviewed ${i} (${e?.endpoint ?? "?"})`;
    if (typeof e?.endpoint !== "string" || !/^[A-Z*,]+ \/\S*$/.test(e.endpoint))
      throw new Error(`${at}: "endpoint" is "<METHOD> <path>", as the check prints it`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 12)
      throw new Error(
        `${at}: "reason" must say why nothing on this endpoint's wire is a credential`,
      );
    if (seenReviewed.has(e.endpoint)) throw new Error(`${at}: listed twice`);
    seenReviewed.add(e.endpoint);
  });
  const seenLinks = new Set();
  bearerLinks.forEach((e, i) => {
    const at = `${path} bearerLinks ${i} (${e?.endpoint ?? "?"})`;
    if (typeof e?.endpoint !== "string" || !/^[A-Z*,]+ \/\S*$/.test(e.endpoint))
      throw new Error(`${at}: "endpoint" is "<METHOD> <path>", as the check prints it`);
    if (typeof e.where !== "string" || e.where.trim().length < 3)
      throw new Error(`${at}: "where" names the field or source that carries the link`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 12)
      throw new Error(`${at}: "reason" must say how the link works (what it opens, how long)`);
    if (seenLinks.has(e.endpoint)) throw new Error(`${at}: listed twice`);
    seenLinks.add(e.endpoint);
  });
  return { fields, endpoints, reviewed, bearerLinks };
}

/**
 * Compares the inventory with the allow-list.
 *   unlisted  [{ endpoint, source, fields }]: endpoints that are not sensitive and hold
 *             credential-shaped fields no entry covers (the failures)
 *   stale     field rules and endpoint entries that cover nothing, and reviewed endpoints that are
 *             gone or now sensitive (reported, never failed)
 *   counted   how many endpoints hold a credential-shaped field, and how many of them are sensitive
 */
export function compare(
  inventory,
  allow = { fields: {}, endpoints: [], reviewed: [], bearerLinks: [] },
) {
  const rules = Object.keys(allow.fields ?? {});
  const usedRules = new Set();
  const byEndpoint = new Map();
  for (const e of allow.endpoints ?? []) {
    if (!byEndpoint.has(e.endpoint)) byEndpoint.set(e.endpoint, new Map());
    byEndpoint.get(e.endpoint).set(e.field, e);
  }
  const usedEntries = new Set();
  const unlisted = [];
  let withCredentials = 0;
  let sensitive = 0;
  for (const endpoint of inventory.endpoints ?? []) {
    const fields = credentialFields(endpoint);
    if (!fields.length) continue;
    withCredentials++;
    if (endpoint.sensitive) sensitive++;
    const id = endpointId(endpoint);
    const listed = byEndpoint.get(id);
    const open = [];
    for (const field of fields) {
      // A bank field or a bearer link is never covered by an entry: its endpoint is sensitive or the
      // check fails.
      if (isBankName(leafOf(field)) || isBearerLinkName(leafOf(field))) {
        open.push(field);
        continue;
      }
      const entry = listed?.get(field);
      if (entry) {
        usedEntries.add(entry);
        continue;
      }
      const rule = rules.find((r) => ruleCovers(r, field));
      if (rule) {
        usedRules.add(rule);
        continue;
      }
      open.push(field);
    }
    if (open.length && !endpoint.sensitive)
      unlisted.push({ endpoint: id, source: endpoint.source ?? "", fields: open });
  }
  // The hand-listed bearer links (a bare `url`, a raw endpoint's query): each is sensitive.
  const goneLinks = [];
  for (const link of allow.bearerLinks ?? []) {
    const found = (inventory.endpoints ?? []).find((x) => endpointId(x) === link.endpoint);
    if (!found) goneLinks.push(link.endpoint);
    else if (!found.sensitive)
      unlisted.push({
        endpoint: link.endpoint,
        source: found.source ?? "",
        fields: [`link:${link.where}`],
      });
  }
  const stale = [
    ...goneLinks.map((e) => `bearerLinks "${e}" (gone)`),
    ...rules.filter((r) => !usedRules.has(r)).map((r) => `field "${r}"`),
    ...(allow.endpoints ?? [])
      .filter((e) => !usedEntries.has(e))
      .map((e) => `endpoint "${e.endpoint}" ${e.field}`),
    ...(allow.reviewed ?? [])
      .filter((e) => {
        const found = (inventory.endpoints ?? []).find((x) => endpointId(x) === e.endpoint);
        return !found || found.sensitive;
      })
      .map((e) => `reviewed "${e.endpoint}" (gone or now sensitive)`),
  ];
  return { unlisted, stale, counted: { withCredentials, sensitive } };
}

// ---- T1 sensitive by default and T2 token paths (ACA-2952 trace leak lane 1) ----------------

/**
 * A path segment word that makes a token-named parameter wherever it sits (inviteToken,
 * tokenHash), unless the name ends in `id`: an identifier of a row (credentialId, the id of a staff
 * licence or a WebAuthn credential) is not the secret itself.
 */
export const TOKEN_PATH_STRONG_WORDS = [
  "token",
  "secret",
  "signature",
  "sig",
  "otp",
  "password",
  "passcode",
  "credential",
  "jwt",
  "bearer",
  "nonce",
  "cookie",
  "authorization",
];

/** A word that makes a token-named parameter only as the LAST word (code and resetCode fire, codeId does not). */
export const TOKEN_PATH_WEAK_WORDS = ["code", "key", "pin", "ticket"];

/**
 * Short names of a secret that fire only as a WHOLE word (f2v, T2 named-around: `:t` is this
 * repository's own token key, `t=` in every link page, feed and upload URL). Matched as one whole
 * word of the name (`:t`, `:T`, `:resetTok`, `:userPwd`), never inside or at the edge of another
 * word (`:theme`, `:tokyo` and `:hmacro` do not fire). Like the strong words, never reviewed.
 */
export const TOKEN_PATH_WHOLE_WORDS = ["t", "tok", "pwd", "passwd", "hmac"];

/**
 * The most entries `tokenPaths.baseline` may hold. It was 17 on 1 Dec 2026 (the F3 paths); trace-leak
 * lane 2 (f2) moved every one out of the path, so it is 0: the baseline is EMPTY and stays empty (a
 * new token path is fixed, never baselined).
 */
export const TOKEN_PATH_BASELINE_MAX = 0;

/** The words a baseline entry's reason must carry: who removes it. */
export const BASELINE_OWNER = "removed by trace-leak lane 2 (F3)";

/**
 * The last day any `tokenPaths.legacy` window may run to (CTO 1 Dec 2026: the calendar feed's
 * compatibility window, the longest one). A legacy entry dated later is refused, so no window is
 * extended past it by editing the policy.
 */
export const TOKEN_PATH_LEGACY_LATEST = "2027-01-31";

const STRONG = new Set(TOKEN_PATH_STRONG_WORDS);
const WHOLE = new Set(TOKEN_PATH_WHOLE_WORDS);
const WEAK = new Set(TOKEN_PATH_WEAK_WORDS);
const singular = (w) => (w.endsWith("s") ? w.slice(0, -1) : w);

/**
 * The strong words matched INSIDE one run-together word (f2, T2 blind spots: `:apitoken`,
 * `:accesstoken`, `:clientsecret`). Only words of 5+ letters: a short one (sig, otp, jwt) inside
 * another word is too often a different word (design, assignment), so those match only as the
 * whole word, its start or its end (`:urlsig`, `:emailotp`, `:sigv4`).
 */
const STRONG_INNER = TOKEN_PATH_STRONG_WORDS.filter((w) => w.length >= 5);
const STRONG_EDGE = TOKEN_PATH_STRONG_WORDS.filter((w) => w.length < 5);

/** Whether one lower-case word holds a strong word (whole, inside, or at an edge for short ones). */
function holdsStrong(w) {
  if (STRONG.has(w) || STRONG.has(singular(w)) || WHOLE.has(w)) return true;
  if (STRONG_INNER.some((s) => w.includes(s))) return true;
  return STRONG_EDGE.some((s) => w.startsWith(s) || w.endsWith(s) || singular(w).endsWith(s));
}

/** Whether a run-together last word ends in a weak word (`:apikey`, `:authcode`, `:resetpin`). */
function endsWeak(w) {
  const s = singular(w);
  return TOKEN_PATH_WEAK_WORDS.some((k) => w.endsWith(k) || s.endsWith(k));
}

/**
 * Whether a path parameter's name (`token`, `inviteToken`, `key`) is token-named. Matched without
 * regard to case (`:APIKEY`, `:ApiKey`, `:apikey` all fire, f2), and one run-together lower-case
 * word is read for the words inside it (`:apikey`, `:accesstoken`, `:urlsig`).
 */
export function isTokenParamName(name) {
  const words = nameWords(name);
  if (!words.length) return false;
  const last = words[words.length - 1];
  if (last === "id" || last === "ids") return false;
  // `:credentialid`, `:tokenid`, `:codeid` written as one word: the row's id, like credentialId.
  const stem = last.replace(/ids?$/, "");
  if (stem !== last && (STRONG.has(stem) || WEAK.has(stem))) return false;
  if (words.some(holdsStrong)) return true;
  return WEAK.has(last) || WEAK.has(singular(last)) || endsWeak(last);
}

/** The path parameters of a path as written (`:token`, `*rest`), with their marker. */
export const pathParamSegments = (path) =>
  String(path ?? "")
    .split("/")
    .filter((s) => s.startsWith(":") || s.startsWith("*"));

/**
 * Whether one segment as written needs an entry: a token-named `:param`, or ANY wildcard (`*path`,
 * f2: a wildcard takes every rest of the URL, so a token can ride it whatever it is named; each
 * wildcard route is reviewed with its reason).
 */
export const isTokenSegment = (segment) =>
  segment.startsWith("*") || isTokenParamName(segment.slice(1));

/** The token-named segments of an endpoint's path: [":token"], and every wildcard. */
export const tokenSegments = (endpoint) => pathParamSegments(endpoint.path).filter(isTokenSegment);

const ENDPOINT_ID = /^[A-Z*,]+ \/\S*$/;

/**
 * The cookie domains a `public` entry's proof host may never be, or sit under: the session
 * cookie's `Domain` per environment (services/id/identity/src/modules/identity/actions/auth-cookies.ts: production
 * `academorix.com`, staging-aws `academorix.online`) and `localhost` (the host-only local cookie).
 * Every endpoint on `api.<domain>` receives the cross-subdomain session cookie from a signed-in
 * browser, so it is never proof.
 */
export const PUBLIC_PROOF_REFUSED_HOSTS = ["academorix.com", "academorix.online", "localhost"];

/** The least an entry's `proof.evidence` says (where the host is configured, why no cookie reaches it). */
export const PUBLIC_PROOF_MIN_EVIDENCE = 40;

const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Why a `public` entry's proof does not hold, or null when it does. The proof is
 * `{ host, evidence }`: the hostname the endpoint is served on, which no browser cookie is scoped to
 * (never a PUBLIC_PROOF_REFUSED_HOSTS domain or a subdomain of one), and evidence of at least
 * PUBLIC_PROOF_MIN_EVIDENCE characters that is not the entry's `reason`. A bare reason, a string
 * proof or a missing proof is refused (CTO 1 Dec 2026, trace leak f1c).
 */
export function publicProofProblem(entry) {
  const proof = entry?.proof;
  if (proof === undefined || proof === null)
    return "no `proof`: a bare reason is not proof; `proof` is { host, evidence } showing the endpoint is unreachable from a cookie-bearing browser";
  if (typeof proof !== "object" || Array.isArray(proof))
    return "`proof` is { host, evidence }, not a sentence: a bare reason is not proof";
  const host = typeof proof.host === "string" ? proof.host.trim().toLowerCase() : "";
  if (!HOSTNAME.test(host) && host !== "localhost")
    return "`proof.host` is the hostname the endpoint is served on (a.example.net)";
  const refused = PUBLIC_PROOF_REFUSED_HOSTS.find((d) => host === d || host.endsWith(`.${d}`));
  if (refused)
    return `\`proof.host\` ${host} is under ${refused}, a domain the session cookie is scoped to: a signed-in browser sends the cookie there`;
  const evidence = typeof proof.evidence === "string" ? proof.evidence.trim() : "";
  if (evidence.length < PUBLIC_PROOF_MIN_EVIDENCE)
    return `\`proof.evidence\` says (in ${PUBLIC_PROOF_MIN_EVIDENCE}+ characters) where the host is configured and why no browser cookie reaches it`;
  if (evidence === String(entry.reason ?? "").trim())
    return "`proof.evidence` repeats the reason: a bare reason is not proof";
  return null;
}

/**
 * Reads and validates packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json. Throws on a malformed entry: a reason
 * of 12+ characters everywhere, "<METHOD> <path>" ids, nothing listed twice, a baseline entry that
 * names its remover (BASELINE_OWNER) and fits TOKEN_PATH_BASELINE_MAX, and a reviewed entry that
 * covers a weak word only (a `:token` is never "not a credential"). Every `public` entry
 * needs a `proof` that holds (publicProofProblem).
 */
export function readPolicy(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const pub = data.public ?? [];
  const baseline = data.tokenPaths?.baseline ?? [];
  const reviewed = data.tokenPaths?.reviewed ?? [];
  const legacy = data.tokenPaths?.legacy ?? [];
  if (!Array.isArray(pub)) throw new Error(`${path}: "public" is an array`);
  if (!Array.isArray(baseline)) throw new Error(`${path}: "tokenPaths.baseline" is an array`);
  if (!Array.isArray(reviewed)) throw new Error(`${path}: "tokenPaths.reviewed" is an array`);
  if (!Array.isArray(legacy)) throw new Error(`${path}: "tokenPaths.legacy" is an array`);
  const seen = new Set();
  pub.forEach((e, i) => {
    const at = `${path} public ${i} (${e?.endpoint ?? "?"})`;
    if (typeof e?.endpoint !== "string" || !ENDPOINT_ID.test(e.endpoint))
      throw new Error(`${at}: "endpoint" is "<METHOD> <path>", as the check prints it`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 12)
      throw new Error(
        `${at}: "reason" must say why no credential, cookie or personal data is on its wire`,
      );
    const proofProblem = publicProofProblem(e);
    if (proofProblem) throw new Error(`${at}: ${proofProblem}`);
    if (seen.has(e.endpoint)) throw new Error(`${at}: listed twice`);
    seen.add(e.endpoint);
  });
  if (baseline.length > TOKEN_PATH_BASELINE_MAX)
    throw new Error(
      `${path}: tokenPaths.baseline holds ${baseline.length} entries, more than ${TOKEN_PATH_BASELINE_MAX}: the baseline only shrinks; move the token out of the path instead`,
    );
  const seenSeg = new Set();
  for (const [list, name] of [
    [baseline, "baseline"],
    [reviewed, "reviewed"],
    [legacy, "legacy"],
  ]) {
    list.forEach((e, i) => {
      const at = `${path} tokenPaths.${name} ${i} (${e?.endpoint ?? "?"})`;
      if (typeof e?.endpoint !== "string" || !ENDPOINT_ID.test(e.endpoint))
        throw new Error(`${at}: "endpoint" is "<METHOD> <path>", as the check prints it`);
      if (typeof e.segment !== "string" || !/^[:*]\w+$/.test(e.segment))
        throw new Error(`${at}: "segment" is the path parameter as written (":token")`);
      if (!pathParamSegments(e.endpoint.split(" ")[1]).includes(e.segment))
        throw new Error(`${at}: "${e.segment}" is not a segment of ${e.endpoint}`);
      if (!isTokenSegment(e.segment))
        throw new Error(`${at}: "${e.segment}" is not token-named, so it needs no entry`);
      if (typeof e.reason !== "string" || e.reason.trim().length < 12)
        throw new Error(`${at}: "reason" must say why`);
      if (name === "baseline" && !e.reason.includes(BASELINE_OWNER))
        throw new Error(`${at}: a baseline entry says "${BASELINE_OWNER}"`);
      if (name === "reviewed" && nameWords(e.segment.slice(1)).some(holdsStrong))
        throw new Error(
          `${at}: "${e.segment}" names a token, secret or signature: it is never reviewed as not a credential (move it out of the path)`,
        );
      if (name === "legacy") {
        const problem = legacyProblem(e);
        if (problem) throw new Error(`${at}: ${problem}`);
      }
      const key = `${e.endpoint}\0${e.segment}`;
      if (seenSeg.has(key)) throw new Error(`${at}: listed twice`);
      seenSeg.add(key);
    });
  }
  const fixtures = data.actorLabels?.fixtures ?? [];
  if (!Array.isArray(fixtures)) throw new Error(`${path}: "actorLabels.fixtures" is an array`);
  const seenFixture = new Set();
  fixtures.forEach((e, i) => {
    const at = `${path} actorLabels.fixtures ${i} (${e?.file ?? "?"})`;
    if (typeof e?.file !== "string" || !/^services\/\S+\.ts$/.test(e.file))
      throw new Error(`${at}: "file" is a services/… .ts path`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 12)
      throw new Error(`${at}: "reason" must say why its labels name fixture people only`);
    if (seenFixture.has(e.file)) throw new Error(`${at}: listed twice`);
    seenFixture.add(e.file);
  });
  return { public: pub, tokenPaths: { baseline, reviewed, legacy }, actorLabels: { fixtures } };
}

/**
 * What is wrong with a `tokenPaths.legacy` entry, or null (f2). A legacy row is an old path form kept
 * for a dated window after its token moved out of the path (old app builds, sent emails, a
 * provider's registered URL, a calendar app's subscription). It needs
 *   removeAfter  a YYYY-MM-DD date no later than TOKEN_PATH_LEGACY_LATEST; past it the check FAILS
 *                (compareTokenPaths `overdue`): delete the route, then the entry;
 *   replacedBy   the "<METHOD> <path>" that took the token out of the path;
 *   answers      what the old row still answers inside the window: "hint" (a redirect or an error
 *                naming the new form, never the data), "gone" (410), "action" (it still does its one
 *                write, with no data in the answer: a push revoke, an unsubscribe, a webhook ack) or
 *                "serve" (it still answers its data: only with the CTO's `ruling`, the calendar feed's
 *                compatibility window and the invite preview while its flag is OFF in production);
 *   window       the row's key in services/platform/service-kit/legacy-window.ts LEGACY_WINDOWS (the runtime gate,
 *                whose date services/platform/service-kit/__tests__/legacy-window.test.ts pins to `removeAfter`).
 */
export function legacyProblem(e) {
  if (typeof e.removeAfter !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.removeAfter))
    return `"removeAfter" is a YYYY-MM-DD date`;
  if (e.removeAfter > TOKEN_PATH_LEGACY_LATEST)
    return `"removeAfter" ${e.removeAfter} is past ${TOKEN_PATH_LEGACY_LATEST}, the longest window`;
  if (typeof e.replacedBy !== "string" || !ENDPOINT_ID.test(e.replacedBy))
    return `"replacedBy" is the "<METHOD> <path>" of the form that took the token out of the path`;
  if (pathParamSegments(e.replacedBy.split(" ")[1]).some(isTokenSegment))
    return `"replacedBy" ${e.replacedBy} still carries a token-named segment`;
  if (!["hint", "gone", "action", "serve"].includes(e.answers))
    return `"answers" is "hint", "gone", "action" or "serve"`;
  if (e.answers === "serve" && (typeof e.ruling !== "string" || e.ruling.trim().length < 12))
    return `"answers": "serve" (the row still answers its data) needs the CTO's "ruling" that allows it`;
  if (typeof e.window !== "string" || !/^[a-z][A-Za-z]+$/.test(e.window))
    return `"window" names the row's window in services/platform/service-kit/legacy-window.ts (LEGACY_WINDOWS)`;
  return null;
}

/** Today as YYYY-MM-DD (UTC), the day legacy windows are read at. */
export const todayUtc = (now = new Date()) => now.toISOString().slice(0, 10);

/**
 * T1. Every exposed endpoint is `sensitive` or listed under `public`.
 *   unlisted  [{ endpoint, source, reason }]: exposed, not sensitive, not listed (the failures)
 *   refused   [{ endpoint, source, reason }]: listed, but the listing is wrong: `auth: true`, a
 *             credential-shaped field, a token-named path segment or no `proof`
 *             (publicProofProblem; failures too)
 *   stale     listed entries that match no exposed endpoint, or one that is sensitive now
 *   counted   { exposed, sensitive, listed }
 */
export function compareExposed(inventory, policy = { public: [] }) {
  const listed = new Map((policy.public ?? []).map((e) => [e.endpoint, e]));
  const used = new Set();
  const unlisted = [];
  const refused = [];
  let exposed = 0;
  let sensitive = 0;
  for (const endpoint of inventory.endpoints ?? []) {
    // Options the inventory could not read (a spread, a computed value): `expose` and `sensitive`
    // are unknown, so the endpoint is never judged by silence (ACA-2952 f1v).
    if (endpoint.unresolvedOptions) {
      refused.push({
        endpoint: endpointId(endpoint),
        source: endpoint.source ?? "",
        reason:
          "its options are not a literal the check can read: write them out in the api(...) call",
      });
      continue;
    }
    if (endpoint.expose !== true) continue;
    exposed++;
    const id = endpointId(endpoint);
    const entry = listed.get(id);
    if (endpoint.sensitive) {
      sensitive++;
      continue;
    }
    const source = endpoint.source ?? "";
    if (!entry) {
      unlisted.push({ endpoint: id, source, reason: "exposed and not `sensitive`" });
      continue;
    }
    used.add(id);
    if (endpoint.auth !== false)
      refused.push({
        endpoint: id,
        source,
        reason:
          "listed as public, but `auth: true`: it receives Authorization or the session cookie",
      });
    else if (credentialFields(endpoint).length)
      refused.push({
        endpoint: id,
        source,
        reason: `listed as public, but holds ${credentialFields(endpoint).join(" ")}`,
      });
    else if (tokenSegments(endpoint).length)
      refused.push({
        endpoint: id,
        source,
        reason: `listed as public, but its path carries ${tokenSegments(endpoint).join(" ")}`,
      });
    else if (publicProofProblem(entry))
      refused.push({
        endpoint: id,
        source,
        reason: `listed as public, but ${publicProofProblem(entry)}`,
      });
  }
  const stale = [...listed.keys()]
    .filter((id) => !used.has(id))
    .map((id) => `public "${id}" (gone, internal or sensitive now)`);
  return { unlisted, refused, stale, counted: { exposed, sensitive, listed: used.size } };
}

/**
 * T2. Every token-named path segment and every wildcard (any endpoint, exposed or internal) is
 * reviewed (a name, not a credential), or a dated legacy row (the baseline is empty since f2).
 *   unlisted  [{ endpoint, source, segment }]: the failures
 *   overdue   [{ endpoint, segment, removeAfter }]: legacy rows past their date (failures too)
 *   stale     entries whose endpoint or segment is gone (lane 2 removed it: delete the entry)
 *   counted   { tokenPaths, baseline, reviewed, legacy }
 */
export function compareTokenPaths(
  inventory,
  policy = { tokenPaths: { baseline: [], reviewed: [], legacy: [] } },
  today = todayUtc(),
) {
  const entries = [
    ...(policy.tokenPaths?.baseline ?? []).map((e) => ({ ...e, list: "baseline" })),
    ...(policy.tokenPaths?.reviewed ?? []).map((e) => ({ ...e, list: "reviewed" })),
    ...(policy.tokenPaths?.legacy ?? []).map((e) => ({ ...e, list: "legacy" })),
  ];
  const byKey = new Map(entries.map((e) => [`${e.endpoint}\0${e.segment}`, e]));
  const used = new Set();
  const unlisted = [];
  let tokenPaths = 0;
  for (const endpoint of inventory.endpoints ?? []) {
    const id = endpointId(endpoint);
    for (const segment of tokenSegments(endpoint)) {
      tokenPaths++;
      const entry = byKey.get(`${id}\0${segment}`);
      if (entry) used.add(entry);
      else unlisted.push({ endpoint: id, source: endpoint.source ?? "", segment });
    }
  }
  const stale = entries
    .filter((e) => !used.has(e))
    .map((e) => `tokenPaths.${e.list} "${e.endpoint}" ${e.segment} (gone)`);
  const count = (list) => entries.filter((e) => e.list === list && used.has(e)).length;
  // A legacy window that has ended fails, used or not: the route and the entry both go (f2).
  const overdue = entries
    .filter((e) => e.list === "legacy" && e.removeAfter < today)
    .map((e) => ({ endpoint: e.endpoint, segment: e.segment, removeAfter: e.removeAfter }));
  return {
    unlisted,
    overdue,
    stale,
    counted: {
      tokenPaths,
      baseline: count("baseline"),
      reviewed: count("reviewed"),
      legacy: count("legacy"),
    },
  };
}

/** The TypeScript compiler, from the services or the repository root (the source cross-check). */
function loadTypeScript(root) {
  for (const from of ["services/package.json", "package.json"]) {
    try {
      return createRequire(join(root, from))("typescript");
    } catch {}
  }
  throw new Error("typescript is not installed: run `pnpm install` first");
}

/**
 * The exposed endpoint declarations of one source file: every call, whatever its callee is named
 * (`api`, `api.raw`, an alias), whose first argument is an object literal with `expose: true` and a
 * `path`. Read with the TypeScript parser, so a comment or a string never counts.
 */
export function exposedDeclarations(ts, fileName, text) {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  let n = 0;
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const arg = node.arguments[0];
      if (arg && ts.isObjectLiteralExpression(arg)) {
        const has = (key, test) =>
          arg.properties.some(
            (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === key && test(p.initializer),
          );
        if (has("expose", (v) => v.kind === ts.SyntaxKind.TrueKeyword) && has("path", () => true))
          n++;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

/**
 * The cross-check of T1 against the source: every service file (not a test, not encore.gen) that
 * declares more exposed endpoints than the inventory holds from it. Such a file has an exposed
 * endpoint the inventory missed (an alias of `api`, a shape the inventory parser can't read),
 * which the inventory-based check above would never see.
 */
export function sourceExposedGaps(root, inventory) {
  const ts = loadTypeScript(root);
  const fromInventory = new Map();
  for (const e of inventory.endpoints ?? [])
    if (e.expose === true) {
      const file = String(e.source ?? "").replace(/:\d+$/, "");
      fromInventory.set(file, (fromInventory.get(file) ?? 0) + 1);
    }
  const gaps = [];
  const walkDir = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walkDir(p);
      else if (name.endsWith(".ts") && !/\.(test|spec)\.ts$|\.d\.ts$/.test(name)) {
        const text = readFileSync(p, "utf8");
        if (!/\bexpose\s*:\s*true\b/.test(text)) continue;
        const n = exposedDeclarations(ts, p, text);
        if (!n) continue;
        const file = relative(root, p).split("\\").join("/");
        const have = fromInventory.get(file) ?? 0;
        if (n > have) gaps.push({ file, declared: n, inventory: have });
      }
    }
  };
  const services = join(root, "services");
  if (existsSync(services)) walkDir(services);
  return gaps;
}

/**
 * The cross-check of T1 against Encore itself (ACA-2952 f1v): Encore's generated entrypoint
 * (services/encore.gen/internal/entrypoints/combined/main.ts, written by `encore gen wrappers`) lists
 * every endpoint Encore parsed, with the `expose` and `auth` it read. An endpoint Encore exposes that
 * the inventory does not (a declaration shape neither parser reads), or one whose `auth` differs, is
 * a gap: T1 would never judge it, or would judge a `public` entry by the wrong `auth`. Skipped (null)
 * when the file is absent (a checkout that never ran `encore gen`).
 */
export function entrypointGaps(root, inventory) {
  const file = join(root, "services/encore.gen/internal/entrypoints/combined/main.ts");
  if (!existsSync(file)) return null;
  return entrypointGapsOf(readFileSync(file, "utf8"), inventory);
}

/** entrypointGaps over the entrypoint's text (exported for tests). */
export function entrypointGapsOf(text, inventory) {
  const encore = new Map();
  const route =
    /apiRoute:\s*\{\s*service:\s*"([^"]+)",\s*name:\s*"([^"]+)",[\s\S]*?endpointOptions:\s*(\{[^\n]*\}),/g;
  for (const m of text.matchAll(route)) {
    let opts;
    try {
      opts = JSON.parse(m[3]);
    } catch {
      opts = { expose: true, auth: true, unreadable: true };
    }
    encore.set(`${m[1]}.${m[2]}`, opts);
  }
  const byKey = new Map((inventory.endpoints ?? []).map((e) => [`${e.service}.${e.endpoint}`, e]));
  const gaps = [];
  for (const [key, opts] of encore) {
    if (opts.expose !== true) continue;
    const e = byKey.get(key);
    if (!e || e.expose !== true)
      gaps.push({ endpoint: key, reason: "Encore exposes it; the inventory does not" });
    else if (Boolean(opts.auth) !== Boolean(e.auth))
      gaps.push({
        endpoint: key,
        reason: `Encore reads auth: ${Boolean(opts.auth)}; the inventory reads auth: ${Boolean(e.auth)}`,
      });
  }
  return gaps;
}

// ---- actor labels (ACA-2952 f1v): a server-built AuthData never carries a person's name --------

/**
 * A label that is a server actor's fixed name: a string literal, an UPPER_SNAKE constant
 * (`SYSTEM`, `ACTOR`), or `<x>.system ?? "<literal>"` (commerce's system actor). Anything else
 * (`await callerName(a)`, `b.sentByName`, `staff.displayName`) may be a person's name.
 */
function isFixedLabel(ts, node) {
  if (!node) return true;
  if (ts.isStringLiteralLike(node)) return true;
  if (ts.isIdentifier(node)) return /^[A-Z][A-Z0-9_]*$/.test(node.text);
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    ts.isStringLiteralLike(node.right) &&
    ts.isPropertyAccessExpression(node.left) &&
    node.left.name.text === "system"
  )
    return true;
  return false;
}

/**
 * The places in one source file where a server-built AuthData is labelled with something that is
 * not a fixed label: an `authAs({ name })` call and an `actorLabel:` property. Encore writes that
 * AuthData into x-encore-meta-authdata and every trace of the calls made with it.
 */
export function actorLabelFindings(ts, fileName, text) {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const out = [];
  const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const visit = (node) => {
    if (ts.isCallExpression(node) && /(^|\.)authAs$/.test(node.expression.getText(sf))) {
      const arg = node.arguments[0];
      if (arg && ts.isObjectLiteralExpression(arg))
        for (const p of arg.properties) {
          if (ts.isShorthandPropertyAssignment(p) && p.name.text === "name")
            out.push({ line: at(p), label: "name" });
          if (ts.isPropertyAssignment(p) && p.name.getText(sf) === "name")
            if (!isFixedLabel(ts, p.initializer))
              out.push({ line: at(p), label: p.initializer.getText(sf) });
        }
    }
    if (ts.isPropertyAssignment(node) && node.name.getText(sf) === "actorLabel")
      if (!isFixedLabel(ts, node.initializer))
        out.push({ line: at(node), label: node.initializer.getText(sf) });
    if (ts.isShorthandPropertyAssignment(node) && node.name.text === "actorLabel")
      out.push({ line: at(node), label: "actorLabel" });
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const TEST_FILE = /\.(test|spec)\.ts$|\.d\.ts$|(^|\/)(testing|test-world|test-helpers?)(\.ts$|\/)/;

/**
 * Every service file (not a test, not encore.gen, not lib/synthetic-auth.ts itself) whose
 * server-built AuthData carries a label that may be a person's name, minus the files
 * `actorLabels.fixtures` names (seeds of the fake demo world, whose people are fixtures).
 */
export function actorLabelGaps(root, policy = { actorLabels: { fixtures: [] } }) {
  const ts = loadTypeScript(root);
  const fixtures = new Set((policy.actorLabels?.fixtures ?? []).map((e) => e.file));
  const gaps = [];
  const used = new Set();
  const walkDir = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walkDir(p);
      else if (name.endsWith(".ts")) {
        const file = relative(root, p).split("\\").join("/");
        if (TEST_FILE.test(file) || file === "services/platform/service-kit/synthetic-auth.ts")
          continue;
        const text = readFileSync(p, "utf8");
        if (!/\bauthAs\b|\bactorLabel\b/.test(text)) continue;
        const found = actorLabelFindings(ts, p, text);
        if (!found.length) continue;
        if (fixtures.has(file)) {
          used.add(file);
          continue;
        }
        for (const f of found) gaps.push({ file, ...f });
      }
    }
  };
  const services = join(root, "services");
  if (existsSync(services)) walkDir(services);
  const stale = [...fixtures].filter((f) => !used.has(f)).map((f) => `actorLabels.fixtures "${f}"`);
  return { gaps, stale };
}

const MODES = ["fields", "exposed", "token-paths", "actor-labels"];

/**
 * The endpoints the registry (services/endpoints.json: `specialCategory`, from `meta.sensitive`,
 * special-category data) marks that Encore does not call sensitive (the inventory has no
 * `sensitive: true`): their request and response would land in traces. Keys are
 * "<service>.<endpoint>", as the registry writes them.
 * Returns [{ key, endpoint, source }]; an endpoint the inventory no longer has is skipped.
 */
export function specialCategoryDisagreements(inventory, registry) {
  const byKey = new Map((inventory.endpoints ?? []).map((e) => [`${e.service}.${e.endpoint}`, e]));
  const out = [];
  for (const [key, row] of Object.entries(registry ?? {})) {
    if (row?.specialCategory !== true) continue;
    const e = byKey.get(key);
    if (e && !e.sensitive) out.push({ key, endpoint: endpointId(e), source: e.source ?? "" });
  }
  return out;
}

/**
 * The guard of ACA-3002 item 3: `sensitive` is Encore's word (traces) and is never a key of
 * services/endpoints.json, whose per-endpoint flag is `specialCategory`. Returns the registry keys
 * ("<service>.<endpoint>") of every row that still has an own `sensitive` key, sorted.
 */
export function registrySensitiveKeys(registry) {
  return Object.entries(registry ?? {})
    .filter(([, row]) => row !== null && typeof row === "object" && Object.hasOwn(row, "sensitive"))
    .map(([key]) => key)
    .sort();
}

export function main(argv = process.argv.slice(2), log = console.log, err = console.error) {
  const here = dirname(fileURLToPath(import.meta.url));
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: "string", default: resolve(here, "..", "..", "..", "..", "..", "..", "..") },
      inventory: { type: "string" },
      allow: { type: "string" },
      policy: { type: "string" },
      only: { type: "string" },
      registry: { type: "string" },
      list: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const modes = values.only
    ? values.only.split(",").map((m) => m.trim())
    : values.inventory
      ? ["fields"]
      : MODES;
  for (const m of modes)
    if (!MODES.includes(m)) throw new Error(`--only: "${m}" is not one of ${MODES.join(", ")}`);
  const root = resolve(values.root);
  const inventoryPath = values.inventory ?? join(root, "apps/e2e/src/__tests__/api/inventory.json");
  const policyPath =
    values.policy ??
    join(root, "packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json");
  const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
  const policy = existsSync(policyPath)
    ? readPolicy(policyPath)
    : {
        public: [],
        tokenPaths: { baseline: [], reviewed: [], legacy: [] },
        actorLabels: { fixtures: [] },
      };
  let code = 0;
  const results = {};
  if (modes.includes("fields"))
    code = Math.max(code, fieldsMain(values, root, inventory, log, err, results));
  if (modes.includes("exposed")) {
    const r = compareExposed(inventory, policy);
    // The source cross-check reads the repository the inventory was written from; a planted
    // inventory (`--inventory`) is compared with `--root` only when the caller says so.
    const rootGiven = argv.some((a) => a === "--root" || a.startsWith("--root="));
    const gaps = values.inventory && !rootGiven ? [] : sourceExposedGaps(root, inventory);
    const encoreGaps =
      (values.inventory && !rootGiven ? null : entrypointGaps(root, inventory)) ?? [];
    results.exposed = { ...r, gaps, encoreGaps };
    if (!values.json) {
      for (const s of r.stale) log(`stale sensitive-by-default entry (delete it): ${s}`);
      if (!r.unlisted.length && !r.refused.length && !gaps.length && !encoreGaps.length)
        log(
          `sensitive-by-default: ${r.counted.exposed} exposed endpoints; ${r.counted.sensitive} are sensitive, ${r.counted.listed} public by proof.`,
        );
      else {
        err(
          "Every exposed endpoint says `sensitive: true` (Encore records its Authorization, Cookie and Set-Cookie headers and its payload otherwise; apps/academorix/docs/src/internal/standards/security.md):",
        );
        for (const u of [...r.unlisted, ...r.refused])
          err(`  ${u.endpoint}  (${u.source})  ${u.reason}`);
        for (const g of encoreGaps)
          err(
            `  ${g.endpoint}: ${g.reason} (services/encore.gen entrypoint): run \`pnpm api:inventory\` after \`encore gen wrappers\`, or write the endpoint's options out`,
          );
        for (const g of gaps)
          err(
            `  ${g.file}: ${g.declared} \`expose: true\` declarations, ${g.inventory} in the inventory: run \`pnpm api:inventory\`, or declare the endpoint with \`api(...)\` from encore.dev/api`,
          );
        err(
          "Add `sensitive: true` to the endpoint's options and run `pnpm api:inventory`. The `public` list in packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json is empty: an entry needs an `auth: false` endpoint with no credential and no personal data on its wire, and a `proof` ({ host, evidence }) that it is served only on a host no browser cookie is scoped to.",
        );
      }
    }
    if (r.unlisted.length || r.refused.length || gaps.length || encoreGaps.length) code = 1;
  }
  if (modes.includes("token-paths")) {
    const r = compareTokenPaths(inventory, policy);
    results.tokenPaths = r;
    if (!values.json) {
      for (const s of r.stale) log(`stale sensitive-by-default entry (delete it): ${s}`);
      if (!r.unlisted.length && !r.overdue.length)
        log(
          `token-paths: ${r.counted.tokenPaths} token-named path segments; ${r.counted.baseline} on the F3 baseline, ${r.counted.reviewed} reviewed as not a credential, ${r.counted.legacy} dated legacy rows.`,
        );
      else {
        if (r.unlisted.length) {
          err(
            "A token in a URL path is recorded in every trace, sensitive or not (apps/academorix/docs/src/internal/standards/security.md): move it into the body, a header, or the query of a sensitive endpoint.",
          );
          for (const u of r.unlisted) err(`  ${u.endpoint}  (${u.source})  ${u.segment}`);
        }
        for (const o of r.overdue)
          err(
            `  legacy window ended ${o.removeAfter}: ${o.endpoint} ${o.segment}: delete the route, then its tokenPaths.legacy entry`,
          );
      }
    }
    if (r.unlisted.length || r.overdue.length) code = 1;
  }
  if (modes.includes("actor-labels")) {
    const r = actorLabelGaps(root, policy);
    results.actorLabels = r;
    if (!values.json) {
      for (const s of r.stale) log(`stale sensitive-by-default entry (delete it): ${s}`);
      if (!r.gaps.length)
        log(
          "actor-labels: every server-built AuthData is labelled with a fixed server actor name.",
        );
      else {
        err(
          "A server-built AuthData never carries a person's name (ACA-2952: Encore writes it into x-encore-meta-authdata and every trace of its calls). Pass the member's userID and no `name`: lib/caller-name.ts reads the name from identity.",
        );
        for (const g of r.gaps) err(`  ${g.file}:${g.line}  ${g.label}`);
      }
    }
    if (r.gaps.length) code = 1;
  }
  // `--json` with the fields check alone prints its result as before; with more, one object per check.
  if (values.json)
    log(
      JSON.stringify(
        modes.length === 1 && modes[0] === "fields" ? results.fields : results,
        null,
        2,
      ),
    );
  return code;
}

/** The `fields` check (the original one): returns its exit code. */
function fieldsMain(values, root, inventory, log, err, results) {
  const allowPath =
    values.allow ??
    join(
      root,
      "packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json",
    );
  const allow = existsSync(allowPath)
    ? readAllowList(allowPath)
    : { fields: {}, endpoints: [], reviewed: [], bearerLinks: [] };
  const result = compare(inventory, allow);
  // The registry is read beside the repository's own inventory; a planted inventory has none unless
  // the caller names one with --registry.
  const registryPath =
    values.registry ?? (values.inventory ? null : join(root, "services/endpoints.json"));
  const registry =
    registryPath && existsSync(registryPath)
      ? JSON.parse(readFileSync(registryPath, "utf8"))
      : null;
  const disagreements = registry ? specialCategoryDisagreements(inventory, registry) : [];
  const retired = registry ? registrySensitiveKeys(registry) : [];
  result.disagreements = disagreements;
  result.registrySensitiveKeys = retired;
  results.fields = result;
  if (values.json) return result.unlisted.length || disagreements.length || retired.length ? 1 : 0;
  if (values.list)
    for (const e of inventory.endpoints ?? []) {
      const fields = credentialFields(e);
      if (fields.length)
        log(`${e.sensitive ? "sensitive" : "-        "}  ${endpointId(e)}  ${fields.join(" ")}`);
    }
  for (const s of result.stale) log(`stale allow-list entry (delete it): ${s}`);
  if (disagreements.length) {
    err(
      "The registry (services/endpoints.json) marks these endpoints `specialCategory` (special-category data) but Encore does not call them sensitive: add `sensitive: true` to their api() options so no request or response lands in a trace (apps/academorix/docs/src/internal/standards/security.md, 'The two meanings of sensitive'):",
    );
    for (const d of disagreements) err(`  ${d.endpoint}  (${d.source})  registry ${d.key}`);
  }
  if (retired.length) {
    err(
      "services/endpoints.json has a `sensitive` key (ACA-3002 item 3): the registry flag is `specialCategory`, and `sensitive` stays Encore's word for traces. Regenerate the rows (`pnpm academorix gen service --all --registry`) or rename the key by hand on a hand-written row:",
    );
    for (const k of retired) err(`  ${k}`);
  }
  if (!result.unlisted.length && !disagreements.length && !retired.length) {
    log(
      `sensitive-credential-fields: ${result.counted.withCredentials} endpoints hold a credential-shaped field; ${result.counted.sensitive} are sensitive, the rest allow-listed with a reason.`,
    );
    return 0;
  }
  if (!result.unlisted.length) return 1;
  err(
    "A credential, a full bank value or a short-lived bearer link in a request or response means `sensitive: true` (apps/academorix/docs/src/internal/standards/security.md):",
  );
  for (const u of result.unlisted) err(`  ${u.endpoint}  (${u.source})  ${u.fields.join(" ")}`);
  err(
    "Add `sensitive: true` to the endpoint's options (Encore then keeps no request or response in its traces) and run `pnpm api:inventory`. Only a field that is not a credential goes in packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json, with its reason; a bank field never does.",
  );
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main());
