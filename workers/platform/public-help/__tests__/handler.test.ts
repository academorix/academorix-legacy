/**
 * The public help Worker end to end over fakes: the both-flags gate (R2), the order of the checks
 * (section 6), no personal data (A6) and what leaves the Worker for the gateway.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { handle } from "../src/handler.ts";
import { SITEVERIFY_URL } from "../src/turnstile.ts";
import { ALL_ON, ASK, HELP_CHUNK, makeWorld, request } from "./fakes.ts";

const modelCalls = (w: ReturnType<typeof makeWorld>) =>
  w.calls.filter((c) => c.url !== SITEVERIFY_URL);

test("both flags on (and this path chosen): the question is answered with a source link", async () => {
  const w = makeWorld();
  const res = await handle(request(w, "/answer", ASK), w.deps);
  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.aiGenerated, true);
  assert.equal(body.local, false);
  assert.deepEqual(body.sources, [
    {
      url: "https://help.academorix.com/en/getting-started/owners",
      title: "Getting started for owners",
    },
  ]);
  assert.equal(modelCalls(w).length, 1);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

for (const off of ["ai.publicHelp", "ai.publicHelp.turnstile", "ai.widget.publicSearch"]) {
  test(`${off} off: not_found before any check, retrieval or model call`, async () => {
    const w = makeWorld({ flags: { ...ALL_ON, [off]: false } });
    const res = await handle(request(w, "/answer", ASK), w.deps);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { code: "not_found" });
    assert.equal(w.calls.length, 0, "no siteverify, no model");
    assert.equal(w.searches.length, 0);
    assert.equal(w.storage.data.size, 0, "no counter touched");
  });
}

for (const [name, flags] of [
  ["missing mirror", null],
  ["malformed mirror", "{not json"],
  ["string 'true' is not on", { ...ALL_ON, "ai.publicHelp.turnstile": "true" }],
] as const) {
  test(`unreadable flags (${name}) fail closed`, async () => {
    const w = makeWorld({ flags });
    const res = await handle(request(w, "/answer", ASK), w.deps);
    assert.equal(res.status, 404);
    assert.equal(w.calls.length, 0);
  });
}

test("the KV read throwing fails closed", async () => {
  const w = makeWorld({ flagsThrow: true });
  assert.equal((await handle(request(w, "/answer", ASK), w.deps)).status, 404);
  assert.equal(w.calls.length, 0);
});

test("status: the site key only while answers are on", async () => {
  const on = makeWorld();
  assert.deepEqual(await (await handle(request(on, "/status"), on.deps)).json(), {
    enabled: true,
    turnstileSiteKey: "0x-site-key",
  });
  const off = makeWorld({ flags: { ...ALL_ON, "ai.publicHelp.turnstile": false } });
  assert.deepEqual(await (await handle(request(off, "/status"), off.deps)).json(), {
    enabled: false,
  });
});

test("no Authorization header or cookie is ever read; only cf-connecting-ip", async () => {
  const w = makeWorld();
  await handle(request(w, "/answer", ASK), w.deps);
  await handle(request(w, "/status"), w.deps);
  assert.deepEqual([...new Set(w.headerReads)], ["cf-connecting-ip"]);
});

test("nothing personal leaves the Worker: no cookie, session, address or provider key", async () => {
  const w = makeWorld();
  await handle(request(w, "/answer", ASK), w.deps);
  for (const c of w.calls) {
    const blob = JSON.stringify({
      url: c.url,
      headers: c.init.headers ?? {},
      body: c.init.body instanceof URLSearchParams ? c.init.body.toString() : c.init.body,
    });
    for (const secretish of ["member-session-token", "member-cookie", "203.0.113.7"])
      assert.ok(!blob.includes(secretish), `${secretish} leaked to ${c.url}`);
  }
  const model = modelCalls(w)[0]!;
  const headers = model.init.headers as Record<string, string>;
  assert.equal(headers["cf-aig-collect-log"], "false");
  assert.equal(headers["cf-aig-collect-log-payload"], "false");
  assert.equal(headers["cf-aig-authorization"], "Bearer test-gateway-token");
  assert.equal(headers["x-api-key"], undefined, "the provider key stays in the gateway");
  assert.equal(headers.cookie, undefined);
  assert.equal(headers.authorization, undefined);
  assert.equal(model.url, "https://gateway.example/v1/acct/gw/anthropic/v1/messages");
});

for (const field of ["userId", "memberId", "academyId", "tenantId", "sessionId"]) {
  test(`a body naming ${field} is refused before Turnstile`, async () => {
    const w = makeWorld();
    const res = await handle(request(w, "/answer", { ...ASK, [field]: "usr_abc12345" }), w.deps);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { code: "bad_request", reason: "unknown_field" });
    assert.equal(w.calls.length, 0);
  });
}

test("a page context with a record or UI actions is refused", async () => {
  const w = makeWorld();
  for (const extra of [{ record: { kind: "athlete", id: "ath_abc12345" } }, { uiActions: ["x"] }]) {
    const res = await handle(
      request(w, "/answer", { ...ASK, context: { ...ASK.context, ...extra } }),
      w.deps,
    );
    assert.equal(res.status, 400);
  }
  assert.equal(w.calls.length, 0);
});

test("Turnstile fails: 403 before limits, retrieval or the model", async () => {
  const w = makeWorld({ turnstile: { success: false } });
  const res = await handle(request(w, "/answer", ASK), w.deps);
  assert.equal(res.status, 403);
  assert.equal(w.calls.length, 1, "siteverify only");
  assert.equal(w.searches.length, 0);
  assert.equal(w.storage.data.size, 0);
});

test("siteverify gets the secret and the token only (no remoteip)", async () => {
  const w = makeWorld();
  await handle(request(w, "/answer", ASK), w.deps);
  const verify = w.calls.find((c) => c.url === SITEVERIFY_URL)!;
  const form = verify.init.body as URLSearchParams;
  assert.deepEqual([...form.keys()].sort(), ["response", "secret"]);
});

test("the burst limit answers 429 with no model call", async () => {
  const w = makeWorld();
  w.burst.visitor = false;
  assert.equal((await handle(request(w, "/answer", ASK), w.deps)).status, 429);
  assert.equal(modelCalls(w).length, 0);
});

test("the eleventh question in an hour is refused", async () => {
  const w = makeWorld();
  for (let i = 0; i < 10; i++)
    assert.equal((await handle(request(w, "/answer", ASK), w.deps)).status, 200);
  const res = await handle(request(w, "/answer", ASK), w.deps);
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { code: "rate_limited" });
  assert.equal(modelCalls(w).length, 10);
});

test("a health or safeguarding question gets the fixed line, no retrieval, no model", async () => {
  const w = makeWorld();
  const res = await handle(
    request(w, "/answer", { ...ASK, question: "My son has asthma, can the coach know?" }),
    w.deps,
  );
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.local, true);
  assert.equal(body.code, "cant_help");
  assert.equal(w.searches.length, 0);
  assert.equal(modelCalls(w).length, 0);
});

test("a cap of 0 means no model call", async () => {
  const w = makeWorld({ flags: { ...ALL_ON, "ai.publicHelp.monthlyCapCredits": 0 } });
  const res = await handle(request(w, "/answer", ASK), w.deps);
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { code: "cap_reached" });
  assert.equal(modelCalls(w).length, 0);
  assert.equal(w.searches.length, 0);
});

test("the question is scrubbed before retrieval and the model", async () => {
  const w = makeWorld();
  const question =
    "I am sam@example.com, +971 50 123 4567, athlete ath_7Hk2mQ9x: how do invoices work?";
  await handle(request(w, "/answer", { ...ASK, question }), w.deps);
  const sent = `${JSON.stringify(w.searches)}${String(modelCalls(w)[0]!.init.body)}`;
  for (const raw of ["sam@example.com", "123 4567", "ath_7Hk2mQ9x"]) assert.ok(!sent.includes(raw));
  assert.ok(w.searches[0]!.query.includes("[email]"));
  assert.equal(w.searches[0]!.ai_search_options.query_rewrite.enabled, false);
});

test("a chunk from outside the corpus never becomes context or a source", async () => {
  const w = makeWorld({
    chunks: [{ text: "secret", score: 0.9, item: { key: "en/console.academorix.com/people.md" } }],
  });
  const body = (await (await handle(request(w, "/answer", ASK), w.deps)).json()) as Record<
    string,
    unknown
  >;
  assert.equal(body.code, "no_answer");
  assert.equal(modelCalls(w).length, 0);
});

test("the cost is settled: the reserve is replaced by the answer's credits", async () => {
  const w = makeWorld({
    model: { text: "Yes.", usage: { input_tokens: 10_000, output_tokens: 1000 } },
  });
  await handle(request(w, "/answer", ASK), w.deps);
  // 10k in * $4 + 1k out * $20 per MTok = $0.06 = 6 credits.
  assert.equal(w.storage.data.get("d:2026-12-01"), 6);
  assert.equal(w.storage.data.get("m:2026-12"), 6);
});

test("an answer bringing in a special-category word is replaced by the fixed line", async () => {
  const w = makeWorld({ model: { text: "Coaches can see the medical notes." } });
  const body = (await (await handle(request(w, "/answer", ASK), w.deps)).json()) as Record<
    string,
    unknown
  >;
  assert.equal(body.code, "cant_help");
});

test("a refusal reads as no answer; a model error is unavailable", async () => {
  const refused = makeWorld({ model: { text: "", stop_reason: "refusal" } });
  const body = (await (await handle(request(refused, "/answer", ASK), refused.deps)).json()) as {
    code?: string;
  };
  assert.equal(body.code, "no_answer");
  const down = makeWorld({ modelStatus: 500 });
  assert.equal((await handle(request(down, "/answer", ASK), down.deps)).status, 503);
});

test("the model request carries the fixed system line, the chunks and the question only", async () => {
  const w = makeWorld();
  await handle(request(w, "/answer", { ...ASK, locale: "ar" }), w.deps);
  const body = JSON.parse(String(modelCalls(w)[0]!.init.body)) as {
    system: string;
    messages: { content: string }[];
    tools?: unknown;
  };
  assert.match(body.system, /Write in Modern Standard Arabic\./);
  assert.equal(body.tools, undefined);
  assert.equal(body.messages.length, 1);
  assert.ok(body.messages[0]!.content.includes(HELP_CHUNK.text));
  assert.ok(body.messages[0]!.content.includes(ASK.question));
});

test("unknown paths and wrong methods", async () => {
  const w = makeWorld();
  assert.equal((await handle(request(w, "/x"), w.deps)).status, 404);
  assert.equal((await handle(request(w, "/answer", undefined, {}, "GET"), w.deps)).status, 405);
});
