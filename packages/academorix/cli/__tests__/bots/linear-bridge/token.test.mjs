// Token and redaction tests: fake fetch, fake env, dummy values. Run: node --test tools/bots/linear-bridge/__tests__
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  getAppToken,
  clearTokenCache,
  hasCredentials,
  SCOPES,
  MissingCredentialsError,
  TokenError,
} from "../../../src/core/bots/linear-bridge/functions/token.function.mjs";
import {
  redact,
  createLogger,
  refusal,
} from "../../../src/core/bots/linear-bridge/functions/safety.function.mjs";
import {
  DUMMY,
  fakeEnv,
  fakeLinear,
} from "../../fixtures/bots/linear-bridge/__tests__/fixtures.mjs";

beforeEach(() => clearTokenCache());

test("the token is fetched once per bot and cached", async () => {
  const f = fakeLinear();
  const env = fakeEnv();
  const a = await getAppToken("salma", { env, fetch: f.fetch });
  const b = await getAppToken("salma", { env, fetch: f.fetch });
  assert.equal(a, DUMMY.token);
  assert.equal(b, DUMMY.token);
  assert.equal(f.tokenCalls().length, 1);
});

test("the request is a client_credentials grant with the chosen scopes", async () => {
  const f = fakeLinear();
  await getAppToken("salma", { env: fakeEnv(), fetch: f.fetch });
  const [call] = f.tokenCalls();
  assert.equal(call.method, "POST");
  const body = new URLSearchParams(call.body);
  assert.equal(body.get("grant_type"), "client_credentials");
  assert.equal(body.get("client_id"), DUMMY.clientId);
  assert.equal(body.get("client_secret"), DUMMY.secret);
  assert.equal(body.get("scope"), SCOPES.join(","));
  assert.deepEqual(SCOPES, ["read", "write", "issues:create", "comments:create"]);
});

test("a token near its expiry is renewed; another bot gets its own token", async () => {
  const f = fakeLinear({
    tokens: ["lin_oauth_FIRSTFIRSTFIRSTFIRSTFIRST0001", "lin_oauth_SECONDSECONDSECONDSECOND0002"],
  });
  const env = fakeEnv(["salma", "kai"]);
  let t = 1_000_000;
  const now = () => t;
  assert.match(await getAppToken("salma", { env, fetch: f.fetch, now }), /FIRST/);
  t += 2592000 * 1000 - 30_000; // inside the one-minute skew
  assert.match(await getAppToken("salma", { env, fetch: f.fetch, now }), /SECOND/);
  await getAppToken("kai", { env, fetch: f.fetch, now });
  assert.equal(f.tokenCalls().length, 3);
});

test("missing credentials fail before any request; hasCredentials reads names only", async () => {
  const f = fakeLinear();
  await assert.rejects(getAppToken("salma", { env: {}, fetch: f.fetch }), MissingCredentialsError);
  await assert.rejects(getAppToken("nobody", { env: {}, fetch: f.fetch }), TokenError);
  assert.equal(f.calls.length, 0);
  assert.equal(hasCredentials("salma", fakeEnv()), true);
  assert.equal(hasCredentials("kai", fakeEnv()), false);
});

test("a refused token request names the status and code, never the body or a credential", async () => {
  const fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: "invalid_client", error_description: `bad ${DUMMY.secret}` }),
  });
  await assert.rejects(getAppToken("salma", { env: fakeEnv(), fetch }), (e) => {
    assert.match(e.message, /HTTP 400 \(invalid_client\)/);
    assert.ok(!e.message.includes(DUMMY.secret));
    return true;
  });
});

test("redact hides exact secret values and token-shaped strings", () => {
  const text = `ok ${DUMMY.secret} and ${DUMMY.token} and ghp_${"a".repeat(24)} and Bearer ${"x".repeat(30)}`;
  const out = redact(text, [DUMMY.secret, DUMMY.token]);
  for (const bad of [DUMMY.secret, DUMMY.token, "ghp_", "Bearer xxx"])
    assert.ok(!out.includes(bad), bad);
  assert.match(out, /\[redacted\]/);
  assert.equal(redact("nothing here", [DUMMY.secret]), "nothing here");
});

test("the logger redacts every line, including a secret that appears later", () => {
  const out = [];
  const err = [];
  let secrets = [];
  const log = createLogger({
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    secrets: () => secrets,
  });
  log.info(`before ${DUMMY.token}`); // token-shaped: caught by pattern even before it is known
  secrets = ["plain-late-secret-value"];
  log.error("late plain-late-secret-value here");
  assert.ok(!out.join("").includes(DUMMY.token));
  assert.ok(!err.join("").includes("plain-late-secret-value"));
  assert.ok(out[0].endsWith("\n") && err[0].endsWith("\n"));
});

test("refusal rules: email, phone, token, long mixed run, empty; ids and hashes pass", () => {
  assert.match(refusal("mail me at someone@example.com"), /email/);
  assert.match(refusal("call +971 50 123 4567 now"), /phone/);
  assert.match(refusal("call 0501234567 now"), /phone/);
  assert.match(refusal(`key ${"xoxb"}-abcdefghijkl-mnopqrst`), /secret/);
  assert.match(refusal(`ghp_${"A".repeat(30)}`), /secret/);
  assert.match(refusal("Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0KkLlMm"), /secret/);
  assert.match(refusal("   "), /empty/);
  assert.equal(
    refusal(
      "ACA-123 passed on commit 3a151bf256b214474671e06f5502c1fd0d93ad64 see https://github.com/o/r/pull/12",
    ),
    null,
  );
});
