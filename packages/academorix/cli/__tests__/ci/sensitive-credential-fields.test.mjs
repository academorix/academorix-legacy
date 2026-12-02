#!/usr/bin/env node
/* Tests for check-sensitive-credential-fields.mjs (ACA-2952, apps/academorix/docs/src/internal/standards/security.md): node:test
 * over planted inventories and allow-lists in temp directories, then the real tree. The last test is
 * the gate: every endpoint whose request or response holds a credential-shaped field is
 * `sensitive: true`, or the allow-list names the field with a reason. The u5 moved-token endpoints
 * (folded in from the former packages/academorix/cli/__tests__/ci/credential-body-sensitive.test.mjs) are pinned just before
 * it, against the service source as well as the inventory. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BANK_WORDS,
  BEARER_LINK_PHRASES,
  CREDENTIAL_WORDS,
  canCarrySecret,
  compare,
  credentialFields,
  endpointId,
  isBankName,
  isBearerLinkName,
  isCredentialName,
  main,
  nameWords,
  readAllowList,
  registrySensitiveKeys,
  ruleCovers,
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
  // s2: the step-up endpoints read by hand and left non-sensitive are recorded as reviewed.
  const allow = readAllowList(
    join(
      root,
      "packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json",
    ),
  );
  const reviewed = new Set(allow.reviewed.map((e) => e.endpoint));
  for (const id of [
    "POST /identity/me/step-up/code",
    "POST /internal/identity/oauth/write-step-up",
    "POST /internal/support/trail/step-up",
  ]) {
    assert.ok(reviewed.has(id), `${id} is recorded as reviewed`);
    assert.ok(byId.has(id) && !byId.get(id).sensitive, `${id} is in the inventory, not sensitive`);
  }
});
