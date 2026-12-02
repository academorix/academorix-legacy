#!/usr/bin/env node
// A credential in a request or response means `sensitive: true` (ACA-2952, CTO 1 Dec 2026;
// apps/academorix/docs/src/internal/standards/security.md "A credential on the wire means a sensitive endpoint").
//
//   node packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs [--root <dir>] [--inventory <file>]
//        [--allow <file>] [--list] [--json]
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
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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
      registry: { type: "string" },
      list: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const root = resolve(values.root);
  const inventoryPath = values.inventory ?? join(root, "apps/e2e/src/__tests__/api/inventory.json");
  const allowPath =
    values.allow ??
    join(
      root,
      "packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json",
    );
  const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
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
  if (values.json) {
    log(JSON.stringify(result, null, 2));
    return result.unlisted.length || disagreements.length || retired.length ? 1 : 0;
  }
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
