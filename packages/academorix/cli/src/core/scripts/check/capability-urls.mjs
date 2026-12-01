// Capability URLs that stay in the path (ACA-2952, CTO ruling 1 Dec 2026; apps/academorix/docs/src/internal/standards/security.md
// "Capability URLs"). A capability URL is a link whose unguessable token IS the permission: the
// player card share (/s/), the certificate QR (/c/), the academy website's draft preview (~preview)
// and the marketing double opt-in confirm link. The CTO keeps them in the path on five conditions,
// and this table holds the evidence for each, route by route:
//
//   unguessable  the token is at least 128 random bits (randomBytes(n) with n >= 16);
//   expiring     the server refuses it after its time;
//   revocable    it can be ended before then;
//   noReferrer   every page answer carries Referrer-Policy: no-referrer;
//   noindex      every page answer says noindex (X-Robots-Tag, or the robots meta as well).
//
// Evidence is one of:
//   { file, random: /…(\d+)…/g, says }  every match's byte count is >= 16 (128 bits);
//   { file, has: /…/, says }            the source still says it (the line that enforces it);
//   { run: async (root) => void, says } a behaviour, run under plain node (no build, no network);
//   { pending: "why" }                  not provable in this repository; the test pins the list.
//
// packages/academorix/cli/__tests__/ci/capability-urls.test.mjs runs every route's evidence (one test per route) in
// `pnpm ci:scripts:test`. An allow-list entry of class `capability`
// (packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json) must name one of these routes (`route`), so a new
// capability URL needs a row here before the URL check lets it in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The five conditions of the CTO's ruling, in order. */
export const PROPERTIES = ["unguessable", "expiring", "revocable", "noReferrer", "noindex"];

/** At least 128 bits. */
export const MIN_RANDOM_BYTES = 16;

const load = (root, file) => import(pathToFileURL(join(root, file)).href);

/** Every header rule of apps/academorix/landing/next.config.mjs whose source is `path` in a language root. */
async function webHeaderRules(root, path) {
  const config = (await load(root, "apps/academorix/landing/next.config.mjs")).default;
  const escaped = path.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const inRoot = new RegExp(`^(?:/[a-z]{2,3}(?:-[A-Za-z]+)?)?${escaped}$`);
  const rules = (await config.headers()).filter((r) => inRoot.test(r.source));
  assert.ok(rules.length >= 15, `${path}: a header rule in every language root (${rules.length})`);
  return rules;
}

const header = (rule, key) =>
  rule.headers.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;

/** The website's token page sends `key: value` in English and in every language root. */
const webHeader = (path, key, value) => async (root) => {
  for (const rule of await webHeaderRules(root, path))
    assert.equal(header(rule, key), value, `${rule.source} ${key}`);
};

/** The sites Worker's answer for a preview page (a 200) carries `key: value`. */
const previewHeader = (key, value) => async (root) => {
  const { withPreviewHeaders } = await load(
    root,
    "apps/sites/sites/src/functions/preview.function.ts",
  );
  const res = await withPreviewHeaders(
    new Response("<html></html>", { status: 200 }),
    "production",
  );
  assert.equal(res.headers.get(key), value, key);
};

/** Every answer of the marketing confirm page carries `key: value`, and the page says so too. */
const confirmHeader = (key, value, meta) => async (root) => {
  const { CONFIRM_PAGE_HEADERS, confirmPage } = await load(
    root,
    "services/academorix/marketing/src/modules/site/actions/confirm-page.ts",
  );
  assert.equal(CONFIRM_PAGE_HEADERS[key], value, key);
  assert.match(confirmPage("t", "b", null), meta);
};

const SHARES =
  "services/academorix/development/src/modules/development/actions/api-shares.action.ts";
const PREVIEW = "services/academorix/marketing/src/modules/site/actions/site-preview.action.ts";
const CONFIRM = "services/academorix/marketing/src/modules/consent/actions/imports.action.ts";
const CERTIFICATE = "apps/academorix/landing/src/components/land/routes/certificate-route.tsx";
const CERTIFICATE_CLIENT = "apps/academorix/landing/src/functions/recognition/client.function.ts";

/** The capability URLs the CTO keeps, with the evidence for each condition. Written out. */
export const CAPABILITY_URLS = [
  {
    id: "player-card-share",
    url: "website /s/:token, app s/[token], GET /public/shares/:token",
    properties: {
      unguessable: [
        { file: SHARES, random: /const token = randomBytes\((\d+)\)/g, says: "32 random bytes" },
      ],
      expiring: [
        {
          file: SHARES,
          has: /if \(!tok \|\| tok\.revokedAt \|\| tok\.expiresAt <= now\) return null;/,
          says: "resolveShare refuses an expired token (shareTtlDays at mint)",
        },
      ],
      revocable: [
        {
          file: SHARES,
          has: /method: "PUT", path: "\/development\/shares\/:token\/revoke"/,
          says: "the sharer or academy managers revoke it; resolveShare refuses a revoked one",
        },
      ],
      noReferrer: [
        {
          run: webHeader("/s/:token", "Referrer-Policy", "no-referrer"),
          says: "apps/academorix/landing/next.config.mjs headers(), every language root",
        },
      ],
      noindex: [
        {
          run: webHeader("/s/:token", "X-Robots-Tag", "noindex, nofollow"),
          says: "apps/academorix/landing/next.config.mjs headers(), every language root",
        },
      ],
    },
  },
  {
    id: "certificate-qr",
    url: "website /c/:token, GET /recognition/public/certificate/:token",
    properties: {
      unguessable: [
        {
          file: CERTIFICATE_CLIENT,
          has: /const TOKEN_SHAPE = \/\^\[A-Za-z0-9_-\]\{22,64\}\$\/;/,
          says: "the page forwards only a token of 22+ base64url characters (128 bits)",
        },
        {
          pending:
            "the issuer (services/recognition) is not in this repository: its contract asks 128 random bits, which only its build can prove",
        },
      ],
      expiring: [
        {
          pending:
            "printed on paper: an expiring QR would break the certificate, and old paper codes can never be reissued (audit row 18); the CTO decides",
        },
      ],
      revocable: [
        {
          file: CERTIFICATE_CLIENT,
          has: /export type CertificateStatus = "valid" \| "revoked" \| "not_found";/,
          says: "the contract answers revoked, and the page shows it",
        },
        { pending: "the issuer (services/recognition) that revokes is not in this repository" },
      ],
      noReferrer: [
        {
          run: webHeader("/c/:token", "Referrer-Policy", "no-referrer"),
          says: "apps/academorix/landing/next.config.mjs headers(), every language root",
        },
        { file: CERTIFICATE, has: /referrer: "no-referrer"/, says: "the page's metadata" },
      ],
      noindex: [
        {
          run: webHeader("/c/:token", "X-Robots-Tag", "noindex, nofollow"),
          says: "apps/academorix/landing/next.config.mjs headers(), every language root",
        },
        {
          file: CERTIFICATE,
          has: /robots: \{ index: false, follow: false \}/,
          says: "the page's metadata",
        },
      ],
    },
  },
  {
    id: "site-preview",
    url: "academy website /~preview/<handle>/… (sites Worker), GET /sites/preview",
    properties: {
      unguessable: [
        {
          file: PREVIEW,
          random: /const handle = randomBytes\((\d+)\)/g,
          says: "the address carries a 24-byte view handle; the 32-byte token never rides a URL",
        },
      ],
      expiring: [
        {
          file: PREVIEW,
          has: /export const VIEW_HANDLE_TTL_SECONDS = 60;/,
          says: "a handle lives 60 s, its grant 10 minutes",
        },
        {
          file: PREVIEW,
          has: /if \(!g \|\| g\.expiresAt <= Date\.now\(\)\) throw notFound\(\);/,
          says: "the public read refuses an expired grant",
        },
      ],
      revocable: [
        {
          file: PREVIEW,
          has: /method: "DELETE", path: "\/marketing\/site\/v2\/preview"/,
          says: "DELETE ends the grant (and every handle bound to it); a publish moves the stamp",
        },
      ],
      noReferrer: [
        {
          run: previewHeader("referrer-policy", "no-referrer"),
          says: "apps/sites/sites/src/functions/preview.function.ts withPreviewHeaders (the Worker, custom-worker.mjs)",
        },
        {
          file: "apps/sites/sites/src/app/site-preview/[locale]/[token]/layout.tsx",
          has: /referrer: "no-referrer"/,
          says: "the preview layout's metadata",
        },
      ],
      noindex: [
        {
          run: previewHeader("x-robots-tag", "noindex, nofollow"),
          says: "apps/sites/sites/src/functions/preview.function.ts withPreviewHeaders",
        },
        {
          file: "apps/sites/sites/src/app/site-preview/[locale]/[token]/layout.tsx",
          has: /robots: \{ index: false, follow: false \}/,
          says: "the preview layout's metadata",
        },
      ],
    },
  },
  {
    id: "marketing-confirm",
    url: "API GET|POST /marketing/confirm/:token (the double opt-in email)",
    properties: {
      unguessable: [
        {
          file: CONFIRM,
          random: /const token = `\$\{tenantId\}\.\$\{randomToken\((\d+)\)\}`;/g,
          says: "24 random bytes after the academy id; only its SHA-256 is stored",
        },
      ],
      expiring: [
        {
          file: CONFIRM,
          has: /if \(!c\.expires_at \|\| new Date\(c\.expires_at\)\.getTime\(\) < now\.getTime\(\)\)/,
          says: "refused after marketing.importConfirmDays (1 to 30 days)",
        },
      ],
      revocable: [
        {
          file: CONFIRM,
          has: /x\.channel === ch && x\.value === "opt_out" && x\.at >= since/,
          says: "the person's own opt-out after the send voids it, channel by channel",
        },
        {
          file: CONFIRM,
          has: /if \(!r \|\| r\.blocker\) return \{ outcome: "unknown" as const, audit: null \};/,
          says: "a person who is no longer a recipient (a minor, not a member) gets nothing",
        },
        {
          file: CONFIRM,
          has: /AND status = 'sent'\s+RETURNING/,
          says: "single use: the first POST claims the row",
        },
      ],
      noReferrer: [
        {
          run: confirmHeader(
            "referrer-policy",
            "no-referrer",
            /<meta name="referrer" content="no-referrer">/,
          ),
          says: "services/academorix/marketing/src/modules/site/actions/confirm-page.ts, every answer",
        },
        {
          file: CONFIRM,
          has: /for \(const \[name, value\] of Object\.entries\(CONFIRM_PAGE_HEADERS\)\) resp\.setHeader\(name, value\);/,
          says: "the handler sends them before anything else",
        },
      ],
      noindex: [
        {
          run: confirmHeader(
            "x-robots-tag",
            "noindex, nofollow",
            /<meta name="robots" content="noindex, nofollow">/,
          ),
          says: "services/academorix/marketing/src/modules/site/actions/confirm-page.ts, every answer",
        },
      ],
    },
  },
];

/** The ids of the routes; an allow-list entry of class `capability` names one. */
export const CAPABILITY_ROUTE_IDS = CAPABILITY_URLS.map((r) => r.id);

/**
 * Checks one piece of evidence under `root`. Resolves to "pending" for a pending note, "ok"
 * otherwise; throws (an assertion error naming the file) when the evidence fails.
 */
export async function checkEvidence(root, evidence, where = "") {
  if (typeof evidence.pending === "string") return "pending";
  if (evidence.run) {
    await evidence.run(root);
    return "ok";
  }
  const text = readFileSync(join(root, evidence.file), "utf8");
  if (evidence.random) {
    const counts = [...text.matchAll(evidence.random)].map((m) => Number(m[1]));
    assert.ok(
      counts.length > 0,
      `${where} ${evidence.file}: the random token is no longer minted here`,
    );
    for (const n of counts)
      assert.ok(
        n >= MIN_RANDOM_BYTES,
        `${where} ${evidence.file}: ${n} random bytes, at least ${MIN_RANDOM_BYTES} (128 bits)`,
      );
    return "ok";
  }
  assert.match(text, evidence.has, `${where} ${evidence.file}: ${evidence.says}`);
  return "ok";
}

/**
 * Checks every property of one route. Resolves to the properties left pending (each has at least
 * one pending note); throws on the first failed evidence or a property with no evidence at all.
 */
export async function checkRoute(root, route) {
  const pending = [];
  for (const property of PROPERTIES) {
    const list = route.properties[property] ?? [];
    assert.ok(list.length > 0, `${route.id}: no evidence for ${property}`);
    let waiting = false;
    for (const evidence of list)
      if ((await checkEvidence(root, evidence, `${route.id} ${property}:`)) === "pending")
        waiting = true;
    if (waiting) pending.push(property);
  }
  return pending;
}
