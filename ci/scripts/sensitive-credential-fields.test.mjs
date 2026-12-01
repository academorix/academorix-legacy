#!/usr/bin/env node
/* Tests for check-sensitive-credential-fields.mjs (ACA-2952, docs/standards/security.md): node:test
 * over planted inventories and allow-lists in temp directories, then the real tree. The last test is
 * the gate: every endpoint whose request or response holds a credential-shaped field is
 * `sensitive: true`, or the allow-list names the field with a reason. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CREDENTIAL_WORDS,
  canCarrySecret,
  compare,
  credentialFields,
  endpointId,
  isCredentialName,
  main,
  nameWords,
  readAllowList,
  ruleCovers,
} from "./check-sensitive-credential-fields.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const script = join(here, "check-sensitive-credential-fields.mjs");

const STR = { type: "string" };

/** One inventory endpoint, as tools/scripts/api-inventory.mjs writes it. */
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
  const inventory = JSON.parse(readFileSync(join(root, "tests/e2e/api/inventory.json"), "utf8"));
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
  ]) {
    assert.ok(byId.has(id), `${id} is in the inventory`);
    assert.equal(byId.get(id).sensitive, true, `${id} is sensitive`);
  }
});
