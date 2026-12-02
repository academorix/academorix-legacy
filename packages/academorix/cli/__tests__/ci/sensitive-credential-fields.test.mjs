#!/usr/bin/env node
/* Tests for check-sensitive-credential-fields.mjs (ACA-2952, apps/academorix/docs/src/internal/standards/security.md): node:test
 * over planted inventories and allow-lists in temp directories, then the real tree. The last test is
 * the gate: every endpoint whose request or response holds a credential-shaped field is
 * `sensitive: true`, or the allow-list names the field with a reason. The u5 moved-token endpoints
 * (folded in from the former packages/academorix/cli/__tests__/ci/credential-body-sensitive.test.mjs) are pinned just before
 * it, against the service source as well as the inventory. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BANK_WORDS,
  BASELINE_OWNER,
  BEARER_LINK_PHRASES,
  CREDENTIAL_WORDS,
  PUBLIC_PROOF_REFUSED_HOSTS,
  TOKEN_PATH_BASELINE_MAX,
  TOKEN_PATH_LEGACY_LATEST,
  actorLabelFindings,
  canCarrySecret,
  compare,
  compareExposed,
  compareTokenPaths,
  credentialFields,
  endpointId,
  entrypointGapsOf,
  isBankName,
  isBearerLinkName,
  isCredentialName,
  main,
  nameWords,
  publicProofProblem,
  isTokenParamName,
  readAllowList,
  readPolicy,
  registrySensitiveKeys,
  ruleCovers,
  sourceExposedGaps,
  specialCategoryDisagreements,
} from "../../src/core/scripts/check/check-sensitive-credential-fields.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..", "..", "..");
const script = join(here, "../../src/core/scripts/check/check-sensitive-credential-fields.mjs");

const STR = { type: "string" };

/** One inventory endpoint, as packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs writes it. */
function endpoint({ method = "POST", path = "/planted", fields = {}, response = null, sensitive }) {
  return {
    service: "planted",
    endpoint: "planted",
    kind: "typed",
    methods: [method],
    path,
    ...(sensitive ? { sensitive: true } : {}),
    fields: Object.entries(fields).map(([name, schema]) => ({
      name,
      wireName: name,
      in: "body",
      required: true,
      schema,
    })),
    response,
    source: "services/planted/api.ts:1",
  };
}

const obj = (properties) => ({ type: "object", properties });

/** Writes an inventory and an allow-list to a temp folder; returns the CLI's exit code and output. */
function runCli(endpoints, allow = { fields: {}, endpoints: [] }) {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-"));
  writeFileSync(join(dir, "inventory.json"), JSON.stringify({ endpoints }));
  writeFileSync(join(dir, "allow.json"), JSON.stringify(allow));
  const r = spawnSync(
    process.execPath,
    [script, "--inventory", join(dir, "inventory.json"), "--allow", join(dir, "allow.json")],
    { encoding: "utf8" },
  );
  return { status: r.status, out: r.stdout + r.stderr };
}

test("the credential words and their plurals fire, as a whole name or one camel or snake word", () => {
  for (const name of [
    ...CREDENTIAL_WORDS,
    "inviteToken",
    "sessionToken",
    "clientSecret",
    "api_key",
    "API_KEY",
    "reset-code",
    "backupCodes",
    "otpCode",
    "pinCode",
    "setCookie",
    "codeVerifier",
    "accessTokens",
    "x2Token",
    "siteAccess",
  ])
    assert.ok(isCredentialName(name), `${name} should fire`);
});

test("the false-positive words never fire", () => {
  for (const name of [
    "postcode",
    "zipcode",
    "keyboard",
    "keystone",
    "pinned",
    "spinner",
    "pinboard",
    "monkey",
    "secretary",
    "tokenizer",
    "otpauth",
    "barcode",
    "encoded",
    "passwordless",
    "signatureless",
    "access",
    "accessEndsAt",
    "accessLevel",
    "accessible",
    "id",
    "name",
  ])
    assert.ok(!isCredentialName(name), `${name} should not fire`);
});

test("the bank words and phrases fire; a masked value and a bank's name do not (ACA-2952 s2)", () => {
  for (const name of [
    ...BANK_WORDS,
    "IBAN",
    "routingCode",
    "wpsEmployerRoutingCode",
    "wpsEmployerId",
    "wpsPersonId",
    "molId",
    "mol_personal_number",
    "swiftCode",
    "bicCode",
    "accountNumber",
    "bankAccountNumber",
    "accountHolder",
    "ibans",
  ])
    assert.ok(isBankName(name), `${name} should fire`);
  for (const name of [
    "ibanMasked",
    "wpsPersonIdMasked",
    "maskedIban",
    "bankName",
    "accountId",
    "numberOfAccounts",
    "molecule",
    "routine",
    "swiftly",
    "accountHolderMasked",
  ])
    assert.ok(!isBankName(name), `${name} should not fire`);
  // A full bank field on a planted endpoint is found on both sides, at any depth.
  const e = endpoint({
    fields: { bank: obj({ iban: STR, routingCode: { anyOf: [STR, { type: "null" }] } }) },
    response: obj({
      payslips: { type: "array", items: obj({ bank: obj({ ibanMasked: STR, routingCode: STR }) }) },
    }),
  });
  assert.deepEqual(credentialFields(e), [
    "request:bank.iban",
    "request:bank.routingCode",
    "response:payslips[].bank.routingCode",
  ]);
});

test("a bank field is never allow-listed: only `sensitive: true` passes it", () => {
  const planted = endpoint({
    method: "GET",
    path: "/finance/settings",
    response: obj({ wpsEmployerRoutingCode: STR }),
  });
  const allow = {
    fields: { wpsEmployerRoutingCode: "the employer's WPS routing code (which bank)" },
    endpoints: [
      {
        endpoint: "GET /finance/settings",
        field: "response:wpsEmployerRoutingCode",
        reason: "the employer's WPS routing code (which bank)",
      },
    ],
  };
  assert.deepEqual(compare({ endpoints: [planted] }, allow).unlisted, [
    {
      endpoint: "GET /finance/settings",
      source: "services/planted/api.ts:1",
      fields: ["response:wpsEmployerRoutingCode"],
    },
  ]);
  assert.deepEqual(compare({ endpoints: [{ ...planted, sensitive: true }] }, allow).unlisted, []);
  const cli = runCli([planted]);
  assert.equal(cli.status, 1);
  assert.match(cli.out, /GET \/finance\/settings .*response:wpsEmployerRoutingCode/);
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-bank-"));
  const write = (data) => {
    const p = join(dir, `allow-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  assert.throws(() => readAllowList(write({ fields: allow.fields })), /bank field/);
  assert.throws(() => readAllowList(write({ endpoints: allow.endpoints })), /bank field/);
  assert.throws(
    () => readAllowList(write({ fields: { "bank.iban": "a planted bank value, never listed" } })),
    /bank field/,
  );
});

test("the bare `key` rule is an exact-name match: key fires nothing, apiKey still fires", () => {
  const real = readAllowList(
    join(
      root,
      "packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json",
    ),
  );
  assert.ok(real.fields.key, "the real allow-list keeps its bare `key` rule");
  // A field named exactly `key`, at the top or under a parent, is covered.
  assert.ok(ruleCovers("key", "request:key"));
  assert.ok(ruleCovers("key", "response:settings[].key"));
  assert.ok(ruleCovers("key", "response:page.key"));
  // A camel part never is: apiKey, streamKey, privateKey, a `.apiKey` under a parent, `x-key`.
  for (const field of [
    "request:apiKey",
    "response:streamKey",
    "response:privateKey",
    "response:provider.apiKey",
    "request:x-key",
    "request:keyValue",
  ])
    assert.ok(!ruleCovers("key", field), `${field} is not covered by the bare key rule`);
  // Through the real allow-list: { key } passes, { apiKey } and { provider: { apiKey } } fail.
  const plain = endpoint({ method: "GET", path: "/planted/key", response: obj({ key: STR }) });
  assert.deepEqual(compare({ endpoints: [plain] }, real).unlisted, []);
  for (const response of [obj({ apiKey: STR }), obj({ provider: obj({ apiKey: STR }) })]) {
    const planted = endpoint({ method: "GET", path: "/planted/api-key", response });
    const { unlisted } = compare({ endpoints: [planted] }, real);
    assert.equal(unlisted.length, 1, JSON.stringify(response));
    assert.match(unlisted[0].fields[0], /apiKey$/);
  }
});

test("a reviewed endpoint goes stale when it is gone or turns sensitive; a bad entry throws", () => {
  const reviewed = [
    { endpoint: "POST /planted/still", reason: "the wire holds no credential at all" },
    { endpoint: "POST /planted/gone", reason: "the wire holds no credential at all" },
    { endpoint: "POST /planted/now-sensitive", reason: "the wire holds no credential at all" },
  ];
  const result = compare(
    {
      endpoints: [
        endpoint({ path: "/planted/still" }),
        endpoint({ path: "/planted/now-sensitive", sensitive: true }),
      ],
    },
    { fields: {}, endpoints: [], reviewed },
  );
  assert.deepEqual(result.unlisted, []);
  assert.deepEqual(result.stale, [
    'reviewed "POST /planted/gone" (gone or now sensitive)',
    'reviewed "POST /planted/now-sensitive" (gone or now sensitive)',
  ]);
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-reviewed-"));
  const write = (data) => {
    const p = join(dir, `allow-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  assert.throws(
    () => readAllowList(write({ reviewed: [{ endpoint: "/x", reason: "a long enough reason" }] })),
    /METHOD/,
  );
  assert.throws(
    () => readAllowList(write({ reviewed: [{ endpoint: "POST /x", reason: "short" }] })),
    /reason/,
  );
  assert.throws(
    () => readAllowList(write({ reviewed: [reviewed[0], reviewed[0]] })),
    /listed twice/,
  );
  assert.doesNotThrow(() => readAllowList(write({ reviewed: [reviewed[0]] })));
});

test("names split at camel humps, acronyms, digits and separators", () => {
  assert.deepEqual(nameWords("inviteToken"), ["invite", "token"]);
  assert.deepEqual(nameWords("APIKey"), ["api", "key"]);
  assert.deepEqual(nameWords("x-api_key"), ["x", "api", "key"]);
  assert.deepEqual(nameWords("v2Secret"), ["v2", "secret"]);
});

test("only a type that can carry a secret counts: free strings, arrays and unions of them", () => {
  assert.ok(canCarrySecret(STR));
  assert.ok(canCarrySecret({ type: "string", nullable: true }));
  assert.ok(canCarrySecret({ type: "array", items: STR }));
  assert.ok(canCarrySecret({ anyOf: [{ type: "number" }, STR] }));
  assert.ok(!canCarrySecret({ type: "boolean" }));
  assert.ok(!canCarrySecret({ type: "number" }));
  assert.ok(!canCarrySecret({ type: "string", enum: ["not_found", "expired"] }));
  assert.ok(!canCarrySecret({ type: "string", format: "date-time" }));
  assert.ok(!canCarrySecret(obj({ token: STR })));
  // hasPassword: boolean and inputTokens: number are no credentials.
  const e = endpoint({
    fields: { hasPassword: { type: "boolean" }, code: { type: "string", enum: ["a"] } },
    response: obj({ inputTokens: { type: "number" } }),
  });
  assert.deepEqual(credentialFields(e), []);
});

test("request fields and response fields at any depth are found, with their side", () => {
  const e = endpoint({
    fields: { token: STR, presented: obj({ code: STR }) },
    response: obj({
      link: obj({ url: STR, token: STR }),
      items: { type: "array", items: obj({ secret: STR }) },
      byId: { type: "object", additionalProperties: obj({ password: STR }) },
    }),
  });
  assert.deepEqual(credentialFields(e), [
    "request:token",
    "request:presented.code",
    "response:link.token",
    "response:items[].secret",
    "response:byId{}.password",
  ]);
  assert.equal(endpointId(e), "POST /planted");
});

test("a raw endpoint's credential-shaped path parameter is a request field", () => {
  const raw = (pathParams, sensitive) => ({
    service: "planted",
    endpoint: "planted",
    kind: "raw",
    raw: true,
    methods: ["PUT"],
    path: `/planted/${pathParams.map((p) => `:${p}`).join("/")}`,
    pathParams,
    ...(sensitive ? { sensitive: true } : {}),
    source: "services/planted/api.ts:1",
  });
  assert.deepEqual(credentialFields(raw(["token"])), ["request:token"]);
  assert.deepEqual(credentialFields(raw(["fileId", "z"])), []);
  assert.equal(compare({ endpoints: [raw(["token"])] }).unlisted.length, 1);
  assert.deepEqual(compare({ endpoints: [raw(["token"], true)] }).unlisted, []);
  // A typed endpoint's path parameters are already among its fields: never counted twice.
  const typed = { ...endpoint({ fields: { token: STR } }), pathParams: ["token"] };
  assert.deepEqual(credentialFields(typed), ["request:token"]);
});

test("a planted endpoint with a credential and no `sensitive` fails", () => {
  const planted = endpoint({ path: "/planted/redeem", fields: { inviteToken: STR } });
  const { unlisted } = compare({ endpoints: [planted] });
  assert.deepEqual(unlisted, [
    {
      endpoint: "POST /planted/redeem",
      source: "services/planted/api.ts:1",
      fields: ["request:inviteToken"],
    },
  ]);
  const cli = runCli([planted]);
  assert.equal(cli.status, 1);
  assert.match(cli.out, /POST \/planted\/redeem .*request:inviteToken/);
  assert.match(cli.out, /sensitive: true/);
});

test("a credential only in the response fails too", () => {
  const planted = endpoint({ response: obj({ link: obj({ token: STR }) }) });
  assert.equal(compare({ endpoints: [planted] }).unlisted.length, 1);
});

test("the same endpoint with `sensitive: true` passes", () => {
  const planted = endpoint({
    fields: { inviteToken: STR },
    response: obj({ sessionToken: STR }),
    sensitive: true,
  });
  const result = compare({ endpoints: [planted] });
  assert.deepEqual(result.unlisted, []);
  assert.deepEqual(result.counted, { withCredentials: 1, sensitive: 1 });
  assert.equal(runCli([planted]).status, 0);
});

test("an allow-listed endpoint field passes; another credential on it still fails", () => {
  const planted = endpoint({
    method: "GET",
    path: "/me/referral",
    response: obj({ code: STR, token: STR }),
  });
  const allow = {
    fields: {},
    endpoints: [
      {
        endpoint: "GET /me/referral",
        field: "response:code",
        reason: "a referral code made to be passed on; grants nothing",
      },
    ],
  };
  const { unlisted } = compare({ endpoints: [planted] }, allow);
  assert.deepEqual(unlisted[0].fields, ["response:token"]);
  const only = endpoint({ method: "GET", path: "/me/referral", response: obj({ code: STR }) });
  assert.deepEqual(compare({ endpoints: [only] }, allow).unlisted, []);
  assert.equal(runCli([only], allow).status, 0);
});

test("an allow-listed field rule covers the name, or the path suffix, everywhere", () => {
  assert.ok(ruleCovers("idempotencyKey", "request:idempotencyKey"));
  assert.ok(ruleCovers("errors[].code", "response:report.rows[].errors[].code"));
  assert.ok(!ruleCovers("errors[].code", "response:code"));
  assert.ok(!ruleCovers("key", "request:apiKey"));
  const planted = endpoint({
    fields: { idempotencyKey: STR },
    response: obj({
      rows: { type: "array", items: obj({ errors: { type: "array", items: obj({ code: STR }) } }) },
    }),
  });
  const allow = {
    fields: {
      idempotencyKey: "the Idempotency-Key header: a replay guard",
      "errors[].code": "a machine-readable error word",
    },
    endpoints: [],
  };
  assert.deepEqual(compare({ endpoints: [planted] }, allow).unlisted, []);
});

test("an entry that covers nothing is reported as stale, never failed", () => {
  const allow = {
    fields: { sportKey: "a sport's catalogue key: public reference data" },
    endpoints: [
      { endpoint: "GET /gone", field: "response:code", reason: "an endpoint that was removed" },
    ],
  };
  const result = compare({ endpoints: [] }, allow);
  assert.deepEqual(result.unlisted, []);
  assert.deepEqual(result.stale, ['field "sportKey"', 'endpoint "GET /gone" response:code']);
  const cli = runCli([], allow);
  assert.equal(cli.status, 0);
  assert.match(cli.out, /stale allow-list entry/);
});

test("the allow-list refuses an entry without a reason, a non-credential name and a bad shape", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-allow-"));
  const write = (data) => {
    const p = join(dir, `allow-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  assert.throws(() => readAllowList(write({ fields: { sportKey: "short" } })), /reason/);
  assert.throws(
    () => readAllowList(write({ fields: { postcode: "a postcode, not a secret" } })),
    /not credential-shaped/,
  );
  assert.throws(
    () =>
      readAllowList(
        write({
          endpoints: [
            { endpoint: "/x", field: "response:code", reason: "a public code by design" },
          ],
        }),
      ),
    /METHOD/,
  );
  assert.throws(
    () =>
      readAllowList(
        write({
          endpoints: [{ endpoint: "GET /x", field: "code", reason: "a public code by design" }],
        }),
      ),
    /request:<path>/,
  );
  const entry = { endpoint: "GET /x", field: "response:code", reason: "a public code by design" };
  assert.throws(() => readAllowList(write({ endpoints: [entry, entry] })), /listed twice/);
  assert.doesNotThrow(() => readAllowList(write({ endpoints: [entry] })));
});

/* The u5 moved-token endpoints (ACA-2952 v2, CTO 1 Dec 2026, adversarial verify of u5; folded in
 * from packages/academorix/cli/__tests__/ci/credential-body-sensitive.test.mjs). A credential that moved out of an API path
 * into a request BODY must not land in the request's trace instead, so every endpoint that takes one
 * of the moved tokens (the body form and its legacy path form alike) says `sensitive: true`. The v2
 * verify found two that did not (the family invite preview and the push device revoke). The check
 * above already sees each one (`request:token`); these cases pin them by name, against the service
 * source (so a stale inventory cannot hide a dropped flag) and the inventory alike. A new endpoint
 * for one of these flows is added here. */

/** [service file, method, path]: each endpoint that carries a moved token (ACA-2952 u5). */
const U5_MOVED_TOKEN_ENDPOINTS = [
  // R1: the family invite preview.
  [
    "services/academorix/people/src/modules/family_invites/actions/invites.action.ts",
    "POST",
    "/people/invites/preview",
  ],
  // Legacy path form: stays until its read is removed (url-credentials-allowlist.json removeAfter
  // "<app release date + 30d>"); this row goes with it.
  [
    "services/academorix/people/src/modules/family_invites/actions/invites.action.ts",
    "GET",
    "/people/invites/preview/:token",
  ],
  // G5: a push device's token.
  [
    "services/platform/notifications/src/modules/notifications/actions/api.action.ts",
    "POST",
    "/notifications/push-devices/revoke",
  ],
  // Legacy path form: stays until its read is removed (url-credentials-allowlist.json); this row
  // goes with it.
  [
    "services/platform/notifications/src/modules/notifications/actions/api.action.ts",
    "DELETE",
    "/notifications/push-devices/:token",
  ],
  // The pay link.
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "POST",
    "/commerce/pay-links/view",
  ],
  // Legacy path form: remove after 2026-12-15 (url-credentials-allowlist.json removeAfter), with
  // the legacy read; until then this row stays.
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "GET",
    "/commerce/pay-links/:token",
  ],
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "POST",
    "/commerce/pay-links/intent",
  ],
  // Legacy path form: remove after 2026-12-15 (url-credentials-allowlist.json removeAfter), with
  // the legacy read; until then this row stays.
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "POST",
    "/commerce/pay-links/:token/intent",
  ],
  // The live score link.
  [
    "services/competitions/competition/src/modules/competition/actions/scoreboard-links.ts",
    "POST",
    "/public/scoreboard",
  ],
  // The Oversight (authority) invitation.
  [
    "services/id/identity/src/modules/identity/actions/authority-members.action.ts",
    "POST",
    "/public/authority/invitations/lookup",
  ],
  // Legacy path form: remove after 2026-12-15 (url-credentials-allowlist.json removeAfter), with
  // the legacy read; until then this row stays.
  [
    "services/id/identity/src/modules/identity/actions/authority-members.action.ts",
    "GET",
    "/public/authority/invitations/:token",
  ],
];

/** Every `api({ … })` options object of a source file (they hold no nested braces). */
function sourceEndpointOptions(source) {
  return [...source.matchAll(/\bapi\(\s*(\{[^{}]*\})/g)].map((m) => {
    const block = m[1];
    const str = (key) => new RegExp(`\\b${key}:\\s*"([^"]*)"`).exec(block)?.[1] ?? null;
    return {
      method: str("method"),
      path: str("path"),
      sensitive: /\bsensitive:\s*true\b/.test(block),
    };
  });
}

test("the source parser reads method, path and sensitive from an options object", () => {
  const src = `export const a = api(
  { expose: true, auth: false, method: "POST", path: "/x/y", sensitive: true },
  async () => ({}),
);
export const b = api(
  {
    expose: true,
    method: "GET",
    path: "/x/:token",
    tags: ["t"],
  },
  async () => ({}),
);`;
  assert.deepEqual(sourceEndpointOptions(src), [
    { method: "POST", path: "/x/y", sensitive: true },
    { method: "GET", path: "/x/:token", sensitive: false },
  ]);
});

const u5Inventory = JSON.parse(
  readFileSync(join(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
);

for (const [file, method, path] of U5_MOVED_TOKEN_ENDPOINTS)
  test(`the u5 moved-token endpoint ${method} ${path} is sensitive (its token stays out of traces)`, () => {
    // The service source declares it once, with `sensitive: true`.
    const declared = sourceEndpointOptions(readFileSync(join(root, file), "utf8")).filter(
      (e) => e.method === method && e.path === path,
    );
    assert.equal(declared.length, 1, `${file}: ${method} ${path} declared once`);
    assert.equal(declared[0].sensitive, true, `${file}: ${method} ${path} needs sensitive: true`);
    // The inventory the check reads agrees: one entry, from that file, sensitive.
    const id = `${method} ${path}`;
    const listed = u5Inventory.endpoints.filter((e) => endpointId(e) === id);
    assert.equal(listed.length, 1, `${id} is in the inventory once`);
    assert.ok(String(listed[0].source).startsWith(`${file}:`), `${id} comes from ${file}`);
    assert.equal(listed[0].sensitive, true, `${id} is sensitive in the inventory`);
    // And the check itself sees the moved token, so dropping the flag fails the gate below too.
    assert.ok(credentialFields(listed[0]).includes("request:token"), `${id} holds request:token`);
  });

test("a short-lived bearer link fires by name: uploadUrl, startUrl, checkoutUrl, authorizeUrl, launchUrl (ACA-3002)", () => {
  for (const [a, b] of BEARER_LINK_PHRASES) {
    const camel = `${a}${b[0].toUpperCase()}${b.slice(1)}`;
    assert.ok(isBearerLinkName(camel), `${camel} should fire`);
    assert.ok(isBearerLinkName(`${a}_${b}`), `${a}_${b} should fire`);
  }
  for (const name of ["uploadUrls", "startUrl", "checkoutUrl", "authorizeUrl", "launchUrl"])
    assert.ok(isBearerLinkName(name), `${name} should fire`);
  // A bare url, an image url and a return url are not a bearer link by name.
  for (const name of [
    "url",
    "photoUrl",
    "logoUrl",
    "returnUrl",
    "redirectUri",
    "uploadedBy",
    "start",
  ])
    assert.ok(!isBearerLinkName(name), `${name} should not fire`);
  // The two words must sit together: upload and url far apart do not make a phrase.
  assert.ok(!isBearerLinkName("uploadSizeUrl"));
});

test("a bearer link needs `sensitive: true`, and is never allow-listed (ACA-3002)", () => {
  const planted = endpoint({
    path: "/tenancy/billing/subscribe",
    response: obj({ checkoutUrl: STR }),
  });
  const allow = {
    fields: {},
    endpoints: [
      {
        endpoint: "POST /tenancy/billing/subscribe",
        field: "response:checkoutUrl",
        reason: "a planted reason that tries to wave the link through",
      },
    ],
  };
  assert.deepEqual(compare({ endpoints: [planted] }, allow).unlisted, [
    {
      endpoint: "POST /tenancy/billing/subscribe",
      source: "services/planted/api.ts:1",
      fields: ["response:checkoutUrl"],
    },
  ]);
  assert.deepEqual(compare({ endpoints: [{ ...planted, sensitive: true }] }, allow).unlisted, []);
  const cli = runCli([planted]);
  assert.equal(cli.status, 1);
  assert.match(cli.out, /response:checkoutUrl/);
  assert.match(cli.out, /short-lived bearer link/);
  assert.equal(runCli([{ ...planted, sensitive: true }]).status, 0);
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-link-"));
  const write = (data) => {
    const p = join(dir, `allow-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  assert.throws(
    () => readAllowList(write({ fields: { startUrl: "a planted rule for a bearer link" } })),
    /bearer link/,
  );
  assert.throws(() => readAllowList(write({ endpoints: allow.endpoints })), /bearer link/);
});

test("the hand-listed bearer links must be sensitive; a gone one is stale, a bad entry throws (ACA-3002)", () => {
  const signed = endpoint({
    method: "GET",
    path: "/files/:fileId/download",
    response: obj({ url: STR, expiresAt: STR }),
  });
  const allow = {
    fields: {},
    endpoints: [],
    reviewed: [],
    bearerLinks: [
      {
        endpoint: "GET /files/:fileId/download",
        where: "response:url",
        reason: "a signed file link that opens one file for whoever holds it",
      },
      {
        endpoint: "GET /gone/link",
        where: "response:url",
        reason: "a planted entry for an endpoint that is gone",
      },
    ],
  };
  // A bare `url` is not name-shaped, so only the list catches it.
  assert.deepEqual(credentialFields(signed), []);
  const open = compare({ endpoints: [signed] }, allow);
  assert.deepEqual(open.unlisted, [
    {
      endpoint: "GET /files/:fileId/download",
      source: "services/planted/api.ts:1",
      fields: ["link:response:url"],
    },
  ]);
  assert.deepEqual(open.stale, ['bearerLinks "GET /gone/link" (gone)']);
  const ok = compare({ endpoints: [{ ...signed, sensitive: true }] }, allow);
  assert.deepEqual(ok.unlisted, []);
  // Through the CLI the file is read as written.
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-links-"));
  writeFileSync(join(dir, "inventory.json"), JSON.stringify({ endpoints: [signed] }));
  writeFileSync(join(dir, "allow.json"), JSON.stringify(allow));
  const run = (inv) =>
    spawnSync(
      process.execPath,
      [script, "--inventory", join(dir, inv), "--allow", join(dir, "allow.json")],
      { encoding: "utf8" },
    );
  assert.equal(run("inventory.json").status, 1);
  writeFileSync(
    join(dir, "inventory-ok.json"),
    JSON.stringify({ endpoints: [{ ...signed, sensitive: true }] }),
  );
  assert.equal(run("inventory-ok.json").status, 0);
  const write = (data) => {
    const p = join(dir, `bad-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  const link = allow.bearerLinks[0];
  assert.throws(
    () => readAllowList(write({ bearerLinks: [{ ...link, reason: "short" }] })),
    /reason/,
  );
  assert.throws(() => readAllowList(write({ bearerLinks: [{ ...link, where: "" }] })), /where/);
  assert.throws(
    () => readAllowList(write({ bearerLinks: [{ ...link, endpoint: "files download" }] })),
    /METHOD/,
  );
  assert.throws(() => readAllowList(write({ bearerLinks: [link, link] })), /listed twice/);
  assert.throws(() => readAllowList(write({ bearerLinks: {} })), /bearerLinks/);
});

test("an endpoint the registry calls special-category is Encore sensitive too (ACA-3002)", () => {
  const medical = {
    ...endpoint({ method: "GET", path: "/medical/roster", response: obj({ names: STR }) }),
    service: "medical",
    endpoint: "medicalRoster",
  };
  const other = {
    ...endpoint({ method: "GET", path: "/other", response: obj({ names: STR }) }),
    service: "other",
    endpoint: "other",
  };
  const registry = {
    "medical.medicalRoster": { specialCategory: true },
    "other.other": { resource: "other" },
    "gone.gone": { specialCategory: true },
  };
  assert.deepEqual(specialCategoryDisagreements({ endpoints: [medical, other] }, registry), [
    {
      key: "medical.medicalRoster",
      endpoint: "GET /medical/roster",
      source: "services/planted/api.ts:1",
    },
  ]);
  assert.deepEqual(
    specialCategoryDisagreements({ endpoints: [{ ...medical, sensitive: true }, other] }, registry),
    [],
  );
  // Through the CLI, a registry is read only when named: a planted inventory has none.
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-registry-"));
  writeFileSync(join(dir, "inventory.json"), JSON.stringify({ endpoints: [medical] }));
  writeFileSync(join(dir, "allow.json"), JSON.stringify({ fields: {}, endpoints: [] }));
  writeFileSync(join(dir, "registry.json"), JSON.stringify(registry));
  const base = [
    script,
    "--inventory",
    join(dir, "inventory.json"),
    "--allow",
    join(dir, "allow.json"),
  ];
  assert.equal(spawnSync(process.execPath, base, { encoding: "utf8" }).status, 0);
  const named = spawnSync(process.execPath, [...base, "--registry", join(dir, "registry.json")], {
    encoding: "utf8",
  });
  assert.equal(named.status, 1);
  assert.match(named.stderr, /GET \/medical\/roster/);
  assert.match(named.stderr, /special-category/);
});

test("`sensitive` is never a key of the registry; the flag is `specialCategory` (ACA-3002 item 3)", () => {
  // The guard: Encore's word for traces never comes back as a registry key, on any row.
  assert.deepEqual(registrySensitiveKeys({}), []);
  assert.deepEqual(registrySensitiveKeys(null), []);
  assert.deepEqual(
    registrySensitiveKeys({
      "a.one": { resource: "a", specialCategory: true },
      "b.two": { resource: "b", sensitive: true },
      "c.three": { resource: "c", sensitive: false },
      "d.four": { resource: "d" },
    }),
    ["b.two", "c.three"],
    "any own `sensitive` key fails, whatever its value",
  );
  // Through the CLI: a planted registry with a `sensitive` key fails and names the row.
  const dir = mkdtempSync(join(tmpdir(), "sensitive-fields-retired-"));
  writeFileSync(join(dir, "inventory.json"), JSON.stringify({ endpoints: [] }));
  writeFileSync(join(dir, "allow.json"), JSON.stringify({ fields: {}, endpoints: [] }));
  const base = [
    script,
    "--inventory",
    join(dir, "inventory.json"),
    "--allow",
    join(dir, "allow.json"),
  ];
  writeFileSync(join(dir, "good.json"), JSON.stringify({ "a.one": { specialCategory: true } }));
  const good = spawnSync(process.execPath, [...base, "--registry", join(dir, "good.json")], {
    encoding: "utf8",
  });
  assert.equal(good.status, 0, good.stdout + good.stderr);
  writeFileSync(join(dir, "bad.json"), JSON.stringify({ "b.two": { sensitive: true } }));
  const bad = spawnSync(process.execPath, [...base, "--registry", join(dir, "bad.json")], {
    encoding: "utf8",
  });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /b\.two/);
  assert.match(bad.stderr, /specialCategory/);
});

test("the ACA-3002 bearer links and the special-category reads are sensitive in the repository", () => {
  const inventory = JSON.parse(
    readFileSync(join(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
  );
  const byId = new Map(inventory.endpoints.map((e) => [endpointId(e), e]));
  const allow = readAllowList(
    join(
      root,
      "packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json",
    ),
  );
  assert.ok(allow.bearerLinks.length >= 16, "the hand-listed bearer links are in the allow-list");
  for (const link of allow.bearerLinks) {
    assert.ok(byId.has(link.endpoint), `${link.endpoint} is in the inventory`);
    assert.equal(byId.get(link.endpoint).sensitive, true, `${link.endpoint} is sensitive`);
  }
  for (const id of [
    // the issue's named class
    "POST /files/uploads",
    "GET /files/:fileId/download",
    "POST /tenancy/billing/subscribe",
    "POST /tenancy/billing/ai-top-up",
    "POST /tenancy/billing/video-top-up",
    "POST /tenancy/billing/portal",
    "POST /commerce/admin/connect/oauth-link",
    "POST /organizations/:id/sso/test",
    "POST /authority/sso/test",
    "POST /identity/academy/sso/test",
    "GET /public/sso/start",
    "GET /support/operator/tenants/:id/erasure/confirmation",
    "POST /calendar-sync/connect",
    "POST /wearables/footbar/connect",
    "POST /marketing/meta-ads/connect",
    "POST /verification/cases/:id/sessions",
    // special-category reads the registry calls sensitive
    "GET /medical/roster",
    "GET /safety/safeguarding/cases/:id",
    "GET /messages/threads/:threadId",
  ]) {
    assert.ok(byId.has(id), `${id} is in the inventory`);
    assert.equal(byId.get(id).sensitive, true, `${id} is sensitive`);
  }
  // The payroll bank fields stay masked (maskIban) on the staff file; the endpoint is sensitive too.
  assert.equal(byId.get("GET /finance/staff/:staffId/file").sensitive, true);
  const registry = JSON.parse(readFileSync(join(root, "services/endpoints.json"), "utf8"));
  assert.deepEqual(specialCategoryDisagreements(inventory, registry), []);
  // ACA-3002 item 3: the committed registry has no `sensitive` key, and the rows that carry the flag say specialCategory.
  assert.deepEqual(registrySensitiveKeys(registry), []);
  assert.ok(
    Object.values(registry).some((row) => row.specialCategory === true),
    "the special-category rows are in the registry",
  );
});

test("the repository: every credential-shaped field is on a sensitive endpoint or allow-listed", () => {
  const lines = [];
  const errors = [];
  const code = main(
    [],
    (l) => lines.push(l),
    (l) => errors.push(l),
  );
  assert.equal(code, 0, errors.join("\n"));
  assert.ok(lines.some((l) => /^sensitive-credential-fields: \d+ endpoints/.test(l)));
  // The endpoints ACA-2952 names stay sensitive (F27, R1, F28, F29).
  const inventory = JSON.parse(
    readFileSync(join(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
  );
  const byId = new Map(inventory.endpoints.map((e) => [endpointId(e), e]));
  for (const id of [
    "POST /notifications/push-devices",
    "GET /people/invites/preview/:token",
    "POST /identity/me/wasnt-me",
    "POST /commerce/admin/invoices/:id/payment-link",
    "POST /commerce/invoices/:id/pay-link",
    "POST /commerce/internal/invoices/reminder-pay-link",
    "POST /internal/commerce/guest-invoices",
    "POST /competition/fixtures/:fixtureId/scoreboard-links",
    // s1v: a credential the field names don't show (a token URL in the response, a header, the
    // query or a raw body), so the check above can't see it and this list keeps it sensitive.
    "POST /calendar/feeds",
    "POST /assistant/channel-links/starts",
    "POST /commerce/admin/connect/onboarding",
    "POST /internal/tenancy/erasure/certificate-link",
    "POST /internal/files/erasure-certificate/url",
    "GET /sites/image",
    "GET /sites/download/:key",
    "GET /notifications/webhooks/whatsapp",
    "POST /integrations/calendar/google/notify",
    "POST /integrations/calendar/microsoft/notify",
    "POST /oauth/register",
    // s2: the staff file and every finance endpoint with full bank values (the check above sees
    // them by their bank fields too), the internal store that receives the bank CSV / WPS SIF as
    // base64, and the step-up starts that hand out a one-time state or a WebAuthn challenge.
    "GET /finance/staff/:staffId/file",
    "GET /finance/pay-profiles",
    "POST /finance/pay-profiles",
    "GET /finance/payroll/preview",
    "POST /finance/pay-runs",
    "GET /finance/pay-runs/:id",
    "POST /finance/pay-runs/:id/adjustments",
    "PUT /finance/pay-runs/:id/approve",
    "PUT /finance/pay-runs/:id/paid",
    "GET /finance/settings",
    "PATCH /finance/settings",
    "PATCH /account/entities/:id",
    "POST /internal/files/generated",
    "POST /identity/me/step-up/sso",
    "POST /identity/me/step-up/passkey/options",
  ]) {
    assert.ok(byId.has(id), `${id} is in the inventory`);
    assert.equal(byId.get(id).sensitive, true, `${id} is sensitive`);
  }
  // s2: the step-up endpoints read by hand and left non-sensitive are recorded as reviewed. The
  // exposed one (POST /identity/me/step-up/code) is sensitive by default since trace leak lane 1.
  assert.equal(byId.get("POST /identity/me/step-up/code")?.sensitive, true);
  const allow = readAllowList(
    join(
      root,
      "packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json",
    ),
  );
  const reviewed = new Set(allow.reviewed.map((e) => e.endpoint));
  for (const id of [
    "POST /internal/identity/oauth/write-step-up",
    "POST /internal/support/trail/step-up",
  ]) {
    assert.ok(reviewed.has(id), `${id} is recorded as reviewed`);
    assert.ok(byId.has(id) && !byId.get(id).sensitive, `${id} is in the inventory, not sensitive`);
  }
});

// ---- T1 sensitive by default and T2 token paths (ACA-2952 trace leak lane 1) ----------------

/** An inventory endpoint for T1 / T2: exposed or internal, typed or raw, with or without auth. */
function wire({
  method = "GET",
  path = "/planted",
  expose = true,
  auth = true,
  raw = false,
  sensitive = false,
  fields = {},
  service = "planted",
  endpoint: name = "planted",
}) {
  return {
    ...endpoint({ method, path, fields, sensitive }),
    service,
    endpoint: name,
    kind: raw ? "raw" : "typed",
    expose,
    auth,
    raw,
    pathParams: path
      .split("/")
      .filter((s) => s.startsWith(":"))
      .map((s) => s.slice(1)),
  };
}

const PUBLIC_HEALTH = {
  endpoint: "GET /health",
  reason: "the uptime probe: no credential, no cookie, ok and a revision only",
  proof: {
    host: "probe.planted-monitor.example",
    evidence:
      "planted: the probe host is a separate registrable domain no session cookie is scoped to",
  },
};

test("T1: an exposed endpoint that is not sensitive fails; sensitive passes; internal is not read", () => {
  const r = compareExposed({
    endpoints: [
      wire({ path: "/planted/open" }),
      wire({ path: "/planted/raw", raw: true }),
      wire({ path: "/planted/closed", sensitive: true }),
      wire({ path: "/internal/planted", expose: false }),
    ],
  });
  assert.deepEqual(
    r.unlisted.map((u) => u.endpoint),
    ["GET /planted/open", "GET /planted/raw"],
  );
  assert.deepEqual(r.counted, { exposed: 3, sensitive: 1, listed: 0 });
});

test("T1: an allow-listed public health endpoint passes", () => {
  const r = compareExposed(
    { endpoints: [wire({ path: "/health", auth: false })] },
    { public: [PUBLIC_HEALTH] },
  );
  assert.deepEqual(r.unlisted, []);
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.counted, { exposed: 1, sensitive: 0, listed: 1 });
});

test("T1: an allow-list entry for an auth-required endpoint fails (the check reads auth from the declaration)", () => {
  const r = compareExposed(
    { endpoints: [wire({ path: "/health", auth: true })] },
    { public: [PUBLIC_HEALTH] },
  );
  assert.equal(r.refused.length, 1);
  assert.match(r.refused[0].reason, /auth: true/);
});

test("T1: a public entry with a credential field or a token in its path fails; a stale one is reported", () => {
  const r = compareExposed(
    {
      endpoints: [
        wire({ method: "POST", path: "/planted/login", auth: false, fields: { password: STR } }),
        wire({ path: "/planted/l/:code", auth: false, raw: true }),
        wire({ path: "/planted/now", auth: false, sensitive: true }),
      ],
    },
    {
      public: [
        { endpoint: "POST /planted/login", reason: "planted: a public sign-in form" },
        { endpoint: "GET /planted/l/:code", reason: "planted: a public short link" },
        { endpoint: "GET /planted/now", reason: "planted: sensitive since" },
        { endpoint: "GET /planted/gone", reason: "planted: removed endpoint" },
      ],
    },
  );
  assert.deepEqual(
    r.refused.map((x) => x.endpoint),
    ["POST /planted/login", "GET /planted/l/:code"],
  );
  assert.deepEqual(r.stale, [
    'public "GET /planted/now" (gone, internal or sensitive now)',
    'public "GET /planted/gone" (gone, internal or sensitive now)',
  ]);
});

test("T1: the CLI fails on a planted exposed endpoint and passes once it is sensitive", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-exposed-"));
  const policy = join(dir, "policy.json");
  writeFileSync(policy, JSON.stringify({ public: [PUBLIC_HEALTH] }));
  const run = (endpoints) => {
    writeFileSync(join(dir, "inventory.json"), JSON.stringify({ endpoints }));
    const r = spawnSync(
      process.execPath,
      [script, "--only", "exposed", "--inventory", join(dir, "inventory.json"), "--policy", policy],
      { encoding: "utf8" },
    );
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const health = wire({ path: "/health", auth: false });
  const bad = run([health, wire({ path: "/planted/open" })]);
  assert.equal(bad.status, 1);
  assert.match(bad.out, /GET \/planted\/open/);
  const good = run([health, wire({ path: "/planted/open", sensitive: true })]);
  assert.equal(good.status, 0, good.out);
  assert.match(good.out, /2 exposed endpoints; 1 are sensitive, 1 public/);
});

test("T1: the source cross-check finds an exposed declaration the inventory lacks (an alias of api)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-source-"));
  mkdirSync(join(dir, "services", "planted"), { recursive: true });
  // the repository's TypeScript, so the planted root needs no install
  writeFileSync(
    join(dir, "services", "package.json"),
    JSON.stringify({ name: "planted", dependencies: {} }),
  );
  const file = join(dir, "services", "planted", "api.ts");
  writeFileSync(
    file,
    [
      'import { api as endpointOf } from "encore.dev/api";',
      "// expose: true in a comment never counts",
      'export const a = endpointOf({ expose: true, auth: true, method: "GET", path: "/a", sensitive: true }, async () => {});',
      'export const b = endpointOf.raw({ expose: true, auth: false, method: "GET", path: "/b" }, async () => {});',
      'export const c = endpointOf({ expose: false, method: "GET", path: "/c" }, async () => {});',
    ].join("\n"),
  );
  // a planted root resolves typescript through the real repository's install
  const ts = join(dir, "node_modules");
  mkdirSync(ts, { recursive: true });
  writeFileSync(
    join(ts, "typescript.cjs"),
    `module.exports = require(${JSON.stringify(join(root, "services", "node_modules", "typescript"))});`,
  );
  mkdirSync(join(ts, "typescript"), { recursive: true });
  writeFileSync(
    join(ts, "typescript", "package.json"),
    JSON.stringify({ name: "typescript", main: "../typescript.cjs" }),
  );
  const one = {
    endpoints: [{ ...wire({ path: "/a", sensitive: true }), source: "services/planted/api.ts:3" }],
  };
  assert.deepEqual(sourceExposedGaps(dir, one), [
    { file: "services/planted/api.ts", declared: 2, inventory: 1 },
  ]);
  const both = {
    endpoints: [
      ...one.endpoints,
      { ...wire({ path: "/b", auth: false, raw: true }), source: "services/planted/api.ts:4" },
    ],
  };
  assert.deepEqual(sourceExposedGaps(dir, both), []);
});

test("T2: token-named path parameters, and the ones that are not", () => {
  for (const name of [
    "token",
    "inviteToken",
    "tokens",
    "code",
    "resetCode",
    "key",
    "apiKey",
    "secret",
    "signature",
    "sig",
    "otp",
    "pin",
    "jwt",
    "nonce",
    "tokenHash",
  ])
    assert.equal(isTokenParamName(name), true, name);
  for (const name of [
    "id",
    "codeId",
    "keyId",
    "credentialId",
    "tokenId",
    "locale",
    "slug",
    "fileId",
  ])
    assert.equal(isTokenParamName(name), false, name);
});

const F3 = (id, segment = ":token") => ({
  endpoint: id,
  segment,
  reason: `a planted F3 path; ${BASELINE_OWNER}`,
});

test("T2: a new token path fails at once; a baseline or reviewed one passes; a gone one is stale", () => {
  const inventory = {
    endpoints: [
      wire({ path: "/people/invites/preview/:token", auth: false }),
      wire({ path: "/settings/:key" }),
      wire({ method: "POST", path: "/planted/reset/:resetCode", auth: false }),
      wire({ method: "POST", path: "/internal/planted/:token", expose: false }),
      wire({ path: "/planted/:credentialId" }),
    ],
  };
  const policy = {
    tokenPaths: {
      baseline: [F3("GET /people/invites/preview/:token"), F3("GET /public/gone/:token")],
      reviewed: [{ endpoint: "GET /settings/:key", segment: ":key", reason: "a setting's name" }],
    },
  };
  const r = compareTokenPaths(inventory, policy);
  assert.deepEqual(
    r.unlisted.map((u) => `${u.endpoint} ${u.segment}`),
    ["POST /planted/reset/:resetCode :resetCode", "POST /internal/planted/:token :token"],
  );
  assert.deepEqual(r.stale, ['tokenPaths.baseline "GET /public/gone/:token" :token (gone)']);
  assert.deepEqual(r.counted, { tokenPaths: 4, baseline: 1, reviewed: 1, legacy: 0 });
});

test("T2: the policy refuses a reviewed token, an unowned or oversized baseline and a bad shape", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-policy-"));
  const write = (data) => {
    const p = join(dir, `policy-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  const ok = {
    endpoint: "GET /settings/:key",
    segment: ":key",
    reason: "a setting's name, not a credential",
  };
  assert.doesNotThrow(() => readPolicy(write({ tokenPaths: { reviewed: [ok] } })));
  assert.throws(
    () =>
      readPolicy(
        write({
          tokenPaths: {
            reviewed: [
              { endpoint: "GET /x/:token", segment: ":token", reason: "not a credential, honest" },
            ],
          },
        }),
      ),
    /never reviewed/,
  );
  assert.throws(
    () =>
      readPolicy(
        write({
          tokenPaths: {
            baseline: [
              { endpoint: "GET /x/:token", segment: ":token", reason: "someone else will fix it" },
            ],
          },
        }),
      ),
    // f2: the baseline is EMPTY (TOKEN_PATH_BASELINE_MAX is 0), so any entry is refused.
    /only shrinks|removed by trace-leak lane 2/,
  );
  const many = Array.from({ length: TOKEN_PATH_BASELINE_MAX + 1 }, (_, i) =>
    F3(`GET /x${i}/:token`),
  );
  assert.throws(() => readPolicy(write({ tokenPaths: { baseline: many } })), /only shrinks/);
  assert.throws(
    () => readPolicy(write({ tokenPaths: { reviewed: [{ ...ok, segment: ":slug" }] } })),
    /not a segment|not token-named/,
  );
  assert.throws(
    () =>
      readPolicy(
        write({
          tokenPaths: { reviewed: [{ ...ok, endpoint: "GET /settings/:name", segment: ":name" }] },
        }),
      ),
    /not token-named/,
  );
  assert.throws(
    () => readPolicy(write({ public: [{ endpoint: "/health", reason: "a monitor probe only" }] })),
    /METHOD/,
  );
  assert.throws(
    () => readPolicy(write({ public: [{ endpoint: "GET /health", reason: "probe" }] })),
    /reason/,
  );
  assert.throws(
    () => readPolicy(write({ public: [PUBLIC_HEALTH, PUBLIC_HEALTH] })),
    /listed twice/,
  );
});

// ---- f1c: the public allow-list is empty; a new entry needs proof (CTO 1 Dec 2026) ----------

test("f1c: the empty public list passes; an entry with a proof that holds passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-public-proof-"));
  const write = (data) => {
    const p = join(dir, `policy-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  assert.deepEqual(readPolicy(write({ public: [] })).public, []);
  assert.deepEqual(readPolicy(write({})).public, []);
  assert.equal(readPolicy(write({ public: [PUBLIC_HEALTH] })).public.length, 1);
  assert.equal(publicProofProblem(PUBLIC_HEALTH), null);
  // T1 passes on an empty list when every exposed endpoint is sensitive.
  const r = compareExposed(
    { endpoints: [wire({ path: "/health", auth: false, sensitive: true })] },
    { public: [] },
  );
  assert.deepEqual([r.unlisted, r.refused, r.stale], [[], [], []]);
});

test("f1c: a public entry without proof fails: no proof, a sentence, a cookie host, thin evidence", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-public-proof-"));
  const write = (data) => {
    const p = join(dir, `policy-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  const { proof: _proof, ...bare } = PUBLIC_HEALTH;
  const evidence = PUBLIC_HEALTH.proof.evidence;
  const cases = [
    [bare, /no `proof`: a bare reason is not proof/],
    [{ ...bare, proof: "a monitor, not a browser: no cookie ever reaches it" }, /not a sentence/],
    [{ ...bare, proof: ["probe.planted-monitor.example"] }, /not a sentence/],
    [{ ...bare, proof: { evidence } }, /proof\.host/],
    [{ ...bare, proof: { host: "not a host", evidence } }, /proof\.host/],
    [{ ...bare, proof: { host: "api.academorix.com", evidence } }, /under academorix\.com/],
    [{ ...bare, proof: { host: "academorix.com", evidence } }, /under academorix\.com/],
    [{ ...bare, proof: { host: "API.Academorix.Com", evidence } }, /under academorix\.com/],
    [{ ...bare, proof: { host: "api.academorix.online", evidence } }, /under academorix\.online/],
    [{ ...bare, proof: { host: "localhost", evidence } }, /under localhost/],
    [{ ...bare, proof: { host: "probe.planted-monitor.example" } }, /proof\.evidence/],
    [
      { ...bare, proof: { host: "probe.planted-monitor.example", evidence: "a probe host" } },
      /proof\.evidence/,
    ],
    [
      { ...bare, proof: { host: "probe.planted-monitor.example", evidence: bare.reason } },
      /repeats the reason/,
    ],
  ];
  for (const [entry, why] of cases) {
    assert.match(String(publicProofProblem(entry)), why, JSON.stringify(entry));
    assert.throws(() => readPolicy(write({ public: [entry] })), why, JSON.stringify(entry));
    // T1 refuses it too, for a policy that did not come through readPolicy.
    const r = compareExposed(
      { endpoints: [wire({ path: "/health", auth: false })] },
      { public: [entry] },
    );
    assert.equal(r.refused.length, 1, JSON.stringify(entry));
    assert.match(r.refused[0].reason, why);
  }
  for (const d of ["academorix.com", "academorix.online"])
    assert.ok(PUBLIC_PROOF_REFUSED_HOSTS.includes(d), `${d}: a session cookie domain is refused`);
});

test("f1c: the CLI fails on a planted public entry without proof", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-public-proof-"));
  const policy = join(dir, "policy.json");
  const { proof: _proof, ...bare } = PUBLIC_HEALTH;
  writeFileSync(policy, JSON.stringify({ public: [bare] }));
  writeFileSync(
    join(dir, "inventory.json"),
    JSON.stringify({ endpoints: [wire({ path: "/health", auth: false })] }),
  );
  const r = spawnSync(
    process.execPath,
    [script, "--only", "exposed", "--inventory", join(dir, "inventory.json"), "--policy", policy],
    { encoding: "utf8" },
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /a bare reason is not proof/);
});

test("the repository: every exposed endpoint is sensitive or public by reason, and no new token path", () => {
  const lines = [];
  const errors = [];
  const code = main(
    ["--only", "exposed,token-paths"],
    (l) => lines.push(l),
    (l) => errors.push(l),
  );
  assert.equal(code, 0, errors.join("\n"));
  assert.ok(lines.some((l) => /^sensitive-by-default: \d+ exposed endpoints/.test(l)));
  assert.ok(lines.some((l) => /^token-paths: \d+ token-named path segments/.test(l)));
  const policy = readPolicy(
    join(root, "packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json"),
  );
  // The public list is EMPTY (f1c, CTO 1 Dec 2026): the 8 former entries are sensitive now.
  assert.deepEqual(policy.public, []);
  // The F3 baseline is the known list of 1 Dec 2026 and only shrinks: an entry outside it fails here.
  const KNOWN_F3 = new Set([
    "GET /people/invites/preview/:token",
    "* /people/leads/unsubscribe/:token",
    "* /marketing/unsubscribe/:token",
    "* /marketing/confirm/:token",
    "PUT /development/shares/:token/revoke",
    "GET /public/shares/:token",
    "GET /commerce/pay-links/:token",
    "POST /commerce/pay-links/:token/intent",
    "PUT /file-uploads/:token",
    "GET /public/authority/invitations/:token",
    "DELETE /notifications/push-devices/:token",
    "POST /integrations/footbar/webhook/:token",
    "GET /go/:code",
    "GET /go/l/:code",
    "GET /public/marketing/l/:code",
    "PUT /notifications/short-links/:code/revoke",
    // found by the f1v verify: the segment was named :file, so T2 could not see the token
    "GET /feeds/:feedId/:token",
  ]);
  for (const e of policy.tokenPaths.baseline)
    assert.ok(KNOWN_F3.has(e.endpoint), `${e.endpoint} is not on the known F3 list`);
  // Encore's sign-in, session and step-up endpoints are sensitive (the cookie and the bearer).
  const inventory = JSON.parse(
    readFileSync(join(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
  );
  const exposed = inventory.endpoints.filter((e) => e.expose === true);
  for (const e of exposed.filter((x) => x.auth !== false))
    assert.equal(e.sensitive, true, `${endpointId(e)} (auth: true) is sensitive`);
  // f1c: the former public probes and metadata documents are sensitive, and so is every exposed one.
  const formerPublic = [
    "GET /health",
    "GET /health/deep",
    "GET /health/pubsub",
    "GET /health/payments-webhook",
    "GET /oauth/jwks",
    "GET /oauth/metadata",
    "GET /.well-known/oauth-protected-resource",
    "GET /.well-known/oauth-protected-resource/mcp",
  ];
  for (const id of formerPublic) {
    const e = exposed.find((x) => endpointId(x) === id);
    assert.ok(e, `${id} is exposed`);
    assert.equal(e.sensitive, true, `${id} is sensitive`);
  }
  for (const e of exposed) assert.equal(e.sensitive, true, `${endpointId(e)} is sensitive`);
});

// ---- f1v: what the adversarial verify found (ACA-2952) ---------------------------------------

const tsCompiler = createRequire(join(root, "services", "package.json"))("typescript");

test("T1: an endpoint whose options the inventory cannot read is refused, never judged by silence", () => {
  const r = compareExposed({
    endpoints: [
      { ...wire({ path: "/planted/spread", expose: false }), unresolvedOptions: true },
      wire({ path: "/planted/closed", sensitive: true }),
    ],
  });
  assert.deepEqual(
    r.refused.map((u) => u.endpoint),
    ["GET /planted/spread"],
  );
  assert.match(r.refused[0].reason, /not a literal/);
});

/** One handler of Encore's generated entrypoint, as `encore gen wrappers` writes it. */
const route = (service, name, opts) => `    {
        apiRoute: {
            service:           "${service}",
            name:              "${name}",
            handler:           ${service}_${name}Impl0,
            raw:               false,
            streamingRequest:  false,
            streamingResponse: false,
        },
        endpointOptions: ${JSON.stringify(opts)},
        middlewares: ${service}_service.default.cfg.middlewares || [],
    },`;

test("T1: Encore's own entrypoint finds an exposed endpoint the inventory lacks or reads with the wrong auth", () => {
  const text = [
    "const handlers: Handler[] = [",
    route("planted", "seen", { expose: true, auth: true, isRaw: false, isStream: false }),
    route("planted", "missed", { expose: true, auth: true, isRaw: false, isStream: false }),
    route("planted", "health", { expose: true, auth: true, isRaw: false, isStream: false }),
    route("planted", "internal", { expose: false, auth: false, isRaw: false, isStream: false }),
    "];",
  ].join("\n");
  const inventory = {
    endpoints: [
      wire({ path: "/seen", sensitive: true, endpoint: "seen" }),
      wire({ path: "/health", auth: false, endpoint: "health" }),
      wire({ path: "/internal", expose: false, endpoint: "internal" }),
    ],
  };
  assert.deepEqual(entrypointGapsOf(text, inventory), [
    { endpoint: "planted.missed", reason: "Encore exposes it; the inventory does not" },
    {
      endpoint: "planted.health",
      reason: "Encore reads auth: true; the inventory reads auth: false",
    },
  ]);
  const fixed = {
    endpoints: [
      ...inventory.endpoints.filter((e) => e.endpoint !== "health"),
      wire({ path: "/missed", sensitive: true, endpoint: "missed" }),
      wire({ path: "/health", auth: true, sensitive: true, endpoint: "health" }),
    ],
  };
  assert.deepEqual(entrypointGapsOf(text, fixed), []);
});

test("actor labels: a server-built AuthData labelled with a person's name is found; a fixed label passes", () => {
  const text = [
    'import { authAs } from "../../lib/synthetic-auth";',
    'const SYSTEM = "System";',
    "export async function f(a, b, actor, staff) {",
    '  authAs({ tenantID: "t", name: "Calendar sync" });',
    '  authAs({ tenantID: "t", name: SYSTEM });',
    '  authAs({ tenantID: "t", name: actor.system ?? "System" });',
    '  authAs({ tenantID: "t", userID: a.userID });',
    '  authAs({ tenantID: "t", userID: a.userID, name: await callerName(a) });',
    '  authAs({ tenantID: "t", name: b.sentByName });',
    "  const name = staff.displayName;",
    '  authAs({ tenantID: "t", name });',
    '  return { userID: "u", actorLabel: staff.displayName };',
    "}",
  ].join("\n");
  assert.deepEqual(
    actorLabelFindings(tsCompiler, "planted.ts", text).map((f) => [f.line, f.label]),
    [
      [8, "await callerName(a)"],
      [9, "b.sentByName"],
      [11, "name"],
      [12, "staff.displayName"],
    ],
  );
});

test("the repository: no server-built AuthData carries a person's name; the calendar feed's token is on the baseline", () => {
  const lines = [];
  const errors = [];
  const code = main(
    ["--only", "actor-labels"],
    (l) => lines.push(l),
    (l) => errors.push(l),
  );
  assert.equal(code, 0, errors.join("\n"));
  assert.ok(lines.some((l) => l.startsWith("actor-labels: ")));
  const policy = readPolicy(
    join(root, "packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json"),
  );
  // Only seeds of the fake demo world may label an AuthData with a (fixture) person's name.
  for (const e of policy.actorLabels.fixtures)
    assert.match(e.file, /\/(demo-|dev-seed)/, `${e.file} is a demo or dev seed`);
  // f2: the calendar feed's old path form is a dated legacy row (the CTO's window to 2027-01-31).
  assert.ok(
    policy.tokenPaths.legacy.some(
      (e) =>
        e.endpoint === "GET /feeds/:feedId/:token" &&
        e.segment === ":token" &&
        e.removeAfter === TOKEN_PATH_LEGACY_LATEST,
    ),
  );
});

// ---- f2: trace leak lane 2 (ACA-2952): the F3 baseline is empty, T2's blind spots closed -------

test("f2 T2: the baseline is EMPTY in the repository and refused when it is not", () => {
  assert.equal(TOKEN_PATH_BASELINE_MAX, 0);
  const policy = readPolicy(
    join(root, "packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json"),
  );
  assert.deepEqual(policy.tokenPaths.baseline, []);
  const inventory = JSON.parse(
    readFileSync(join(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
  );
  const r = compareTokenPaths(inventory, policy, "2026-12-01");
  assert.deepEqual(r.unlisted, [], JSON.stringify(r.unlisted));
  assert.deepEqual(r.overdue, []);
  assert.deepEqual(r.stale, []);
  assert.equal(r.counted.baseline, 0);
  // The upload token left the path with no window (a URL lives 15 minutes): no entry at all.
  const listed = new Set([
    ...policy.tokenPaths.legacy.map((e) => e.endpoint),
    ...policy.tokenPaths.reviewed.map((e) => e.endpoint),
  ]);
  assert.ok(!listed.has("PUT /file-uploads/:token"), "PUT /file-uploads/:token is deleted");
  for (const id of ["GET /go/:code", "GET /go/l/:code", "GET /public/marketing/l/:code"])
    assert.ok(
      policy.tokenPaths.reviewed.some((e) => e.endpoint === id),
      `${id} is reviewed as a name`,
    );
});

test("f2 T2: one run-together lower-case word and any letter case are read for the words inside", () => {
  for (const name of [
    "apikey",
    "APIKEY",
    "ApiKEY",
    "accesstoken",
    "clientsecret",
    "urlsig",
    "sigv4",
    "emailotp",
    "authcode",
    "resetpin",
    "SECRET",
    "Token",
    "refreshtokens",
    "xsignature",
  ])
    assert.equal(isTokenParamName(name), true, name);
  for (const name of [
    "tokenid",
    "credentialid",
    "codeid",
    "keyids",
    "design",
    "assignment",
    "locale",
    "slug",
    "fontstack",
    "range",
    "feedId",
    "source",
  ])
    assert.equal(isTokenParamName(name), false, name);
});

test("f2 T2: a wildcard route needs an entry whatever it is named; a token-named one is never reviewed", () => {
  const inventory = {
    endpoints: [
      wire({ path: "/auth/*path", auth: false, method: "*" }),
      wire({ path: "/planted/*rest", auth: false }),
    ],
  };
  const policy = {
    tokenPaths: {
      reviewed: [
        { endpoint: "* /auth/*path", segment: "*path", reason: "the auth mount, reviewed" },
      ],
    },
  };
  const r = compareTokenPaths(inventory, policy, "2026-12-01");
  assert.deepEqual(
    r.unlisted.map((u) => `${u.endpoint} ${u.segment}`),
    ["GET /planted/*rest *rest"],
  );
  const dir = mkdtempSync(join(tmpdir(), "sensitive-wild-"));
  const p = join(dir, "policy.json");
  writeFileSync(
    p,
    JSON.stringify({
      tokenPaths: {
        reviewed: [{ endpoint: "GET /x/*token", segment: "*token", reason: "a wildcard, honest" }],
      },
    }),
  );
  assert.throws(() => readPolicy(p), /never reviewed/);
});

test("f2 T2: a legacy row is dated, capped at 2027-01-31, names its replacement, and fails once overdue", () => {
  const dir = mkdtempSync(join(tmpdir(), "sensitive-legacy-"));
  const write = (data) => {
    const p = join(dir, `policy-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  const ok = {
    endpoint: "DELETE /notifications/push-devices/:token",
    segment: ":token",
    window: "pushDeviceRevoke",
    removeAfter: "2026-12-15",
    replacedBy: "POST /notifications/push-devices/revoke",
    answers: "action",
    reason: "old app builds revoke here on sign-out",
  };
  assert.doesNotThrow(() => readPolicy(write({ tokenPaths: { legacy: [ok] } })));
  const bad = [
    [{ ...ok, removeAfter: "soon" }, /YYYY-MM-DD/],
    [{ ...ok, removeAfter: "2027-02-01" }, /past 2027-01-31/],
    [{ ...ok, replacedBy: "POST /x/:token/revoke" }, /still carries a token/],
    [{ ...ok, replacedBy: "nope" }, /replacedBy/],
    [{ ...ok, answers: "data" }, /answers/],
    [{ ...ok, answers: "serve" }, /ruling/],
    [{ ...ok, window: undefined }, /window/],
  ];
  for (const [entry, re] of bad)
    assert.throws(() => readPolicy(write({ tokenPaths: { legacy: [entry] } })), re);
  assert.doesNotThrow(() =>
    readPolicy(
      write({
        tokenPaths: { legacy: [{ ...ok, answers: "serve", ruling: "CTO 1 Dec 2026 window" }] },
      }),
    ),
  );
  const inventory = {
    endpoints: [wire({ method: "DELETE", path: "/notifications/push-devices/:token" })],
  };
  const policy = { tokenPaths: { legacy: [ok] } };
  assert.deepEqual(compareTokenPaths(inventory, policy, "2026-12-15").overdue, []);
  assert.deepEqual(compareTokenPaths(inventory, policy, "2026-12-16").overdue, [
    {
      endpoint: "DELETE /notifications/push-devices/:token",
      segment: ":token",
      removeAfter: "2026-12-15",
    },
  ]);
  assert.equal(compareTokenPaths(inventory, policy, "2026-12-16").counted.legacy, 1);
});

test("f2v T2: a short secret name fires as a whole word only, and is never reviewed", () => {
  for (const name of ["t", "T", "tok", "resetTok", "pwd", "userPwd", "passwd", "hmac", "urlHmac"])
    assert.equal(isTokenParamName(name), true, name);
  for (const name of ["theme", "tokyo", "target", "type", "hmacro", "x", "tId"])
    assert.equal(isTokenParamName(name), false, name);
  const inventory = { endpoints: [wire({ path: "/planted/open/:t", auth: false })] };
  assert.deepEqual(
    compareTokenPaths(inventory, { tokenPaths: { reviewed: [] } }, "2026-12-01").unlisted.map(
      (u) => `${u.endpoint} ${u.segment}`,
    ),
    ["GET /planted/open/:t :t"],
  );
  const dir = mkdtempSync(join(tmpdir(), "sensitive-whole-"));
  const p = join(dir, "policy.json");
  writeFileSync(
    p,
    JSON.stringify({
      tokenPaths: {
        reviewed: [
          { endpoint: "GET /planted/open/:t", segment: ":t", reason: "a short name, honest" },
        ],
      },
    }),
  );
  assert.throws(() => readPolicy(p), /never reviewed/);
});
