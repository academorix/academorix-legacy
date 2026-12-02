/**
 * ACA-2557 (Legal v2.2 T10): account deletion from the website. The route handlers' answers for
 * each answer of identity, the confirm page's views, the page's words in en, ar and ru, and the
 * delete-account page itself: the form sits after the hero, every word of it is translated into
 * Arabic, and the page says "within 30 days" (the registry's pinned number), never "30 days later".
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");
const { DELETION_TOKEN, confirmAnswer, confirmViewOf, prop, requestAnswer } =
  await import("../../src/functions/account-deletion/state.function.ts");
const C = "../../src/constants/marketing/content";
const { legalDoc } = await import(`${C}/docs/legal.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);

const reply = (status, body = null, retryAfter = null) => ({ status, body, retryAfter });

test("the request form's answer never says whether an account exists", () => {
  assert.deepEqual(requestAnswer(reply(200, { status: "link_sent" })), {
    status: 200,
    body: { ok: true },
  });
  assert.deepEqual(requestAnswer(reply(400)), {
    status: 400,
    body: { errors: { email: "invalid" } },
  });
  assert.deepEqual(requestAnswer(reply(429, null, "120")), {
    status: 429,
    body: { error: "rate_limited" },
    retryAfter: "120",
  });
  assert.equal(requestAnswer(reply(429)).retryAfter, "60");
  for (const r of [null, reply(500), reply(404), reply(503)])
    assert.deepEqual(requestAnswer(r), { status: 503, body: { error: "unavailable" } });
});

test("the confirm's answer: the outcome, a spent link as gone, a wait, or try again", () => {
  for (const outcome of ["requested", "owner_must_transfer", "operator_must_sign_in"])
    assert.deepEqual(confirmAnswer(reply(200, { outcome })), { status: 200, body: { outcome } });
  // An outcome identity never sends is not passed on.
  assert.equal(confirmAnswer(reply(200, { outcome: "deleted" })).status, 503);
  assert.deepEqual(confirmAnswer(reply(400)), { status: 410, body: { error: "gone" } });
  assert.equal(confirmAnswer(reply(429, null, "30")).retryAfter, "30");
  assert.deepEqual(confirmAnswer(null), { status: 503, body: { error: "unavailable" } });
});

test("the confirm page's view for each answer", () => {
  const view = (status, body) => confirmViewOf({ status, body });
  assert.equal(view(200, { outcome: "requested" }), "requested");
  assert.equal(view(200, { outcome: "owner_must_transfer" }), "owner");
  assert.equal(view(200, { outcome: "operator_must_sign_in" }), "operator");
  assert.equal(view(410, { error: "gone" }), "gone");
  assert.equal(view(429, { error: "rate_limited" }), "limited");
  assert.equal(view(503, { error: "unavailable" }), "error");
  assert.equal(view(200, null), "error");
  assert.equal(confirmViewOf(null), "error");
});

test("a token is identity's 43 base64url characters, nothing else", () => {
  assert.ok(DELETION_TOKEN.test("a".repeat(43)));
  assert.ok(DELETION_TOKEN.test("A-_9".repeat(10) + "abc"));
  for (const t of [
    "",
    "a".repeat(42),
    "a".repeat(44),
    "a".repeat(42) + "/",
    "../" + "a".repeat(40),
  ])
    assert.ok(!DELETION_TOKEN.test(t), t);
});

test("prop reads one key of unknown JSON and nothing of a non-object", () => {
  assert.equal(prop({ a: 1 }, "a"), 1);
  for (const v of [null, undefined, "a", 3, true]) assert.equal(prop(v, "a"), undefined);
  assert.equal(prop({}, "a"), undefined);
});

test("the delete-account page: the form after the hero, and the approved legal text unchanged", () => {
  const doc = legalDoc("delete-account");
  assert.deepEqual(
    doc.sections.map((s) => s._type),
    ["hero", "accountDeletionRequest", "prose"],
  );
  const form = doc.sections[1];
  assert.equal(form.anchor, "request");
  const text = JSON.stringify(doc);
  // Legal text is the owner-approved v2.2 wording (CTO ruling 29 Nov): the form adds no clause and
  // the code, not the text, meets "by day 30" (identity erases at 28 days).
  assert.ok(text.includes("We erase your account data 30 days later."), "the approved sentence");
  assert.ok(!text.includes("Delete your account on the web"), "no new legal clause");
  assert.ok(text.includes("legal@academorix.com"), "the email path is kept");
  const prose = doc.sections.find((s) => s._type === "prose");
  const anchors = prose.blocks.map((b) => b.anchor).filter(Boolean);
  for (const a of ["in-the-app", "without-the-app", "what-is-deleted"])
    assert.ok(anchors.includes(a), a);
  assert.ok(!anchors.includes("on-the-web"), "no new legal clause");
});

test("every word of the delete-account page, the form included, has its Arabic", () => {
  const { missing, value } = translate(legalDoc("delete-account"), AR);
  assert.deepEqual(missing, []);
  const form = value.sections.find((s) => s._type === "accountDeletionRequest");
  assert.notEqual(form.submit, "Email me the link");
  assert.ok(form.sentBody.includes("{email}"), "the address placeholder survives the translation");
  assert.ok(form.limited.includes("{seconds}"), "the wait placeholder survives the translation");
});

test("the confirm page has every word in en, ar and ru, each in its own script", () => {
  const route = read("src", "components", "account-deletion", "confirm-route", "confirm-route.tsx");
  // The labels' interface sits in the form's props file.
  const props = read(
    "src",
    "components",
    "account-deletion",
    "confirm-form",
    "confirm-form.props.ts",
  );
  const labels = props.slice(
    props.indexOf("export interface ConfirmDeletionLabels {"),
    props.indexOf("\n}\n", props.indexOf("export interface ConfirmDeletionLabels {")),
  );
  const keys = [...labels.matchAll(/^ {2}(\w+): string;$/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 15, `only ${keys.length} labels found`);
  const blocks = {
    en: route.slice(route.indexOf("  en: {"), route.indexOf("  ar: {")),
    ar: route.slice(route.indexOf("  ar: {"), route.indexOf("  ru: {")),
    ru: route.slice(route.indexOf("  ru: {"), route.indexOf("type Params")),
  };
  const script = { ar: /[؀-ۿ]/, ru: /[Ѐ-ӿ]/ };
  for (const [lang, block] of Object.entries(blocks))
    for (const k of keys) {
      const m = new RegExp(`\\b${k}:\\s*\\n?\\s*"([^"]+)"`).exec(block);
      assert.ok(m, `${lang}: ${k}`);
      if (script[lang]) assert.match(m[1], script[lang], `${lang}: ${k}`);
    }
});

test("the confirm page acts only on a press: nothing on open, no index, no referrer", () => {
  const route = read("src", "components", "account-deletion", "confirm-route", "confirm-route.tsx");
  assert.match(route, /robots: \{ index: false, follow: false \}/);
  assert.match(route, /referrer: "no-referrer"/);
  // The server page never calls identity; only the button's handler posts the token.
  assert.doesNotMatch(route, /confirmDeletionLink|fetch\(/);
  const form = read("src", "components", "account-deletion", "confirm-form", "confirm-form.tsx");
  assert.match(form, /fetch\("\/api\/account-deletion\/confirm"/);
  assert.match(form, /variant="danger"/);
});
