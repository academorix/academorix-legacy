// The Help Centre Assistant (ACA-2732), its browser and route parts: which answers a visitor reads,
// how the source numbers are drawn, and what the route forwards (the question and language only;
// the visitor's address only with our Workers' proof). `pnpm --filter @academorix/docs test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  apiOrigin,
  EDGE_PROOF_HEADER,
  forwardHeaders,
  readAskBody,
  relayAnswer,
  relayStatus,
  TURNSTILE_TOKEN_MAX,
} from "../../src/functions/assistant-proxy.mjs";
import {
  answerParagraphs,
  askAssistant,
  assistantEnabled,
  assistantStatus,
  ASSISTANT_ROUTE,
  cleanAskQuestion,
  offersAsk,
  QUESTION_MAX,
  readAssistantResult,
  sourceHref,
} from "../../src/functions/assistant.mjs";
import { CONTENT_SECURITY_POLICY } from "../../src/functions/edge.function.mjs";
import {
  DOCS_TURNSTILE_ACTION,
  TURNSTILE_ORIGIN,
  TURNSTILE_SCRIPT_URL,
  turnstileLanguage,
} from "../../src/functions/turnstile.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(join(app, p), "utf8");

const SOURCES = [
  { n: 1, path: "/schedule-and-attendance/registers", title: "Registers" },
  { n: 2, path: "/getting-started/roles", title: "Roles and permissions" },
];

test("a question is one trimmed line under the limit; the ask row needs a few characters and the switch", () => {
  assert.equal(cleanAskQuestion("  How do I\n take a register?  "), "How do I take a register?");
  assert.equal(cleanAskQuestion("   "), null);
  assert.equal(cleanAskQuestion("x".repeat(QUESTION_MAX + 1)), null);
  assert.equal(cleanAskQuestion(42), null);
  assert.equal(offersAsk(true, "How do I take a register?"), true);
  assert.equal(offersAsk(true, "ab"), false);
  assert.equal(offersAsk(false, "How do I take a register?"), false);
});

test("an answered result needs its cited pages; one without is read as not found", () => {
  assert.deepEqual(
    readAssistantResult(200, { outcome: "answered", answer: "Submit it [1].", sources: SOURCES }),
    { kind: "answered", answer: "Submit it [1].", sources: SOURCES },
  );
  assert.deepEqual(
    readAssistantResult(200, { outcome: "answered", answer: "Submit it.", sources: [] }),
    { kind: "not_found" },
  );
  // A source that is not a Help Centre path, or numbered out of order, is dropped.
  assert.deepEqual(
    readAssistantResult(200, {
      outcome: "answered",
      answer: "See [1].",
      sources: [{ n: 1, path: "https://evil.example", title: "X" }],
    }),
    { kind: "not_found" },
  );
  assert.deepEqual(
    readAssistantResult(200, {
      outcome: "answered",
      answer: "See [1].",
      sources: [{ n: 2, path: "/a", title: "A" }],
    }),
    { kind: "not_found" },
  );
});

test("each other answer is one state of the view", () => {
  assert.deepEqual(readAssistantResult(200, { outcome: "declined", answer: "Ask your academy." }), {
    kind: "declined",
    answer: "Ask your academy.",
  });
  assert.deepEqual(readAssistantResult(200, { outcome: "not_found", answer: "" }), {
    kind: "not_found",
  });
  assert.deepEqual(readAssistantResult(429, { code: "resource_exhausted" }), { kind: "limited" });
  assert.deepEqual(readAssistantResult(404, { code: "not_found" }), { kind: "off" });
  assert.deepEqual(readAssistantResult(503, { code: "unavailable" }), { kind: "error" });
  assert.deepEqual(readAssistantResult(200, null), { kind: "error" });
});

test("source numbers become marks only for the answer's own sources; paragraphs split on blank lines", () => {
  assert.deepEqual(answerParagraphs("Open it [1]. Ask [2][1].\n\nSee [7] too.", 2), [
    [
      { type: "text", text: "Open it" },
      { type: "cite", n: 1 },
      { type: "text", text: ". Ask" },
      { type: "cite", n: 2 },
      { type: "cite", n: 1 },
      { type: "text", text: "." },
    ],
    [{ type: "text", text: "See [7] too." }],
  ]);
  assert.deepEqual(answerParagraphs("  \n\n ", 1), []);
});

test("a cited page opens in the reader's language", () => {
  assert.equal(sourceHref("/getting-started/roles", "ar"), "/ar/getting-started/roles");
  assert.equal(sourceHref("/", "ru"), "/ru");
});

test("the browser asks only this site's route, without credentials, and never throws", async () => {
  const seen = [];
  const ok = async (url, init) => {
    seen.push({ url, init });
    return new Response(
      JSON.stringify({ outcome: "answered", answer: "Submit it [1].", sources: [SOURCES[0]] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const r = await askAssistant("  How do I submit a register? ", "ar", ok);
  assert.equal(r.kind, "answered");
  assert.equal(seen[0].url, ASSISTANT_ROUTE);
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.credentials, "omit");
  assert.deepEqual(JSON.parse(seen[0].init.body), {
    question: "How do I submit a register?",
    locale: "ar",
  });
  const broken = async () => {
    throw new TypeError("offline");
  };
  assert.deepEqual(await askAssistant("How?", "en", broken), { kind: "error" });
  assert.deepEqual(await askAssistant("  ", "en", ok), { kind: "error" });
  assert.equal(await assistantEnabled(broken), false);
  const on = async () => new Response(JSON.stringify({ enabled: true }), { status: 200 });
  const off = async () => new Response(JSON.stringify({ enabled: false }), { status: 200 });
  assert.equal(await assistantEnabled(on), true);
  assert.equal(await assistantEnabled(off), false);
});

test("the route asks only an https backend (http on this machine), from its env var", () => {
  assert.equal(apiOrigin("https://api.academorix.com"), "https://api.academorix.com");
  assert.equal(apiOrigin("https://api.academorix.com/"), "https://api.academorix.com");
  assert.equal(apiOrigin("http://localhost:4000"), "http://localhost:4000");
  assert.equal(apiOrigin("http://api.academorix.com"), null);
  assert.equal(apiOrigin("https://user:pw@api.academorix.com"), null);
  assert.equal(apiOrigin("not a url"), null);
  assert.equal(apiOrigin(undefined), null);
});

test("the route forwards the question and language only", () => {
  assert.deepEqual(readAskBody({ question: " How? ", locale: "ru", cookie: "x", email: "a@b.c" }), {
    question: "How?",
    locale: "ru",
  });
  assert.deepEqual(readAskBody({ question: "How?", locale: "fr" }), {
    question: "How?",
    locale: "en",
  });
  assert.equal(readAskBody({ question: "" }), null);
  assert.equal(readAskBody(null), null);
});

test("the visitor's address goes on only with our Workers' proof", () => {
  assert.deepEqual(forwardHeaders("203.0.113.9", undefined), {
    "content-type": "application/json",
  });
  assert.deepEqual(forwardHeaders(null, "proof"), { "content-type": "application/json" });
  assert.deepEqual(forwardHeaders("203.0.113.9", "proof"), {
    "content-type": "application/json",
    "x-forwarded-for": "203.0.113.9",
    [EDGE_PROOF_HEADER]: "proof",
  });
});

test("the route relays the wire fields only, and a typed error code", () => {
  assert.deepEqual(
    relayAnswer(200, {
      outcome: "answered",
      answer: "A [1].",
      sources: SOURCES,
      aiGenerated: true,
      debug: "x",
    }),
    {
      status: 200,
      body: { outcome: "answered", answer: "A [1].", sources: SOURCES, aiGenerated: true },
    },
  );
  assert.deepEqual(relayAnswer(429, { code: "resource_exhausted", message: "slow down" }), {
    status: 429,
    body: { code: "resource_exhausted" },
  });
  assert.deepEqual(relayAnswer(500, {}), { status: 503, body: { code: "unavailable" } });
});

test("the route is dynamic, sends no credentials of the visitor and never follows a redirect", () => {
  const route = read("src/app/api/assistant/route.ts");
  assert.match(route, /export const dynamic = "force-dynamic"/);
  assert.doesNotMatch(route, /cookie|authorization/i);
  assert.equal(route.match(/redirect: "manual"/g)?.length, 2);
});

test("every entry point shows only while the backend has the Assistant on", () => {
  const button = read("src/components/brand-illustration/assistant-button.tsx");
  assert.match(button, /if \(!on \|\| !enabled\) return null;/);
  const dialog = read("src/components/search-dialog/search-dialog.tsx");
  assert.match(dialog, /offersAsk\(assistant, search\.search\)/);
});

test("the Assistant's words exist in every language, Arabic sources with the Arabic comma", () => {
  const copy = read("src/constants/copy.constant.ts");
  for (const key of [
    "open",
    "askRow",
    "asking",
    "byline",
    "thinking",
    "fromPages",
    "privacy",
    "notFound",
    "limited",
    "unavailable",
    "contact",
    "back",
    "emptyPrompt",
  ])
    assert.equal(copy.match(new RegExp(`\\n      ${key}:`, "g"))?.length, 3, key);
  assert.match(copy, /`المصدر \$\{n\}: صفحة في مركز المساعدة، \$\{title\}`/);
});

// --- Cloudflare Turnstile (ACA-2952 wave f1): inert until the backend asks, fail closed after ---

const SITE = "0x4AAAAAAAtestSiteKey00"; // shape only: not a real key

test("the route forwards a Turnstile token only when one came, and never an oversized one", () => {
  assert.deepEqual(readAskBody({ question: "How?", locale: "en", turnstileToken: "tok" }), {
    question: "How?",
    locale: "en",
    turnstileToken: "tok",
  });
  assert.deepEqual(readAskBody({ question: "How?", turnstileToken: "" }), {
    question: "How?",
    locale: "en",
  });
  assert.deepEqual(readAskBody({ question: "How?", turnstileToken: 42 }), {
    question: "How?",
    locale: "en",
  });
  assert.deepEqual(
    readAskBody({ question: "How?", turnstileToken: "x".repeat(TURNSTILE_TOKEN_MAX + 1) }),
    { question: "How?", locale: "en" },
  );
});

test("the status reaches the browser with a site key only while on and in Cloudflare's shape", () => {
  assert.deepEqual(relayStatus(true, { enabled: true }), { enabled: true });
  assert.deepEqual(relayStatus(true, { enabled: true, turnstileSiteKey: SITE }), {
    enabled: true,
    turnstileSiteKey: SITE,
  });
  assert.deepEqual(relayStatus(true, { enabled: false, turnstileSiteKey: SITE }), {
    enabled: false,
  });
  assert.deepEqual(relayStatus(false, { enabled: true, turnstileSiteKey: SITE }), {
    enabled: false,
  });
  assert.deepEqual(relayStatus(true, { enabled: true, turnstileSiteKey: '"><img>' }), {
    enabled: true,
  });
  assert.deepEqual(relayStatus(true, null), { enabled: false });
});

test("the browser reads the site key from the status and sends the token with the question", async () => {
  const withKey = async () =>
    new Response(JSON.stringify({ enabled: true, turnstileSiteKey: SITE }), { status: 200 });
  assert.deepEqual(await assistantStatus(withKey), { enabled: true, siteKey: SITE });
  const noKey = async () => new Response(JSON.stringify({ enabled: true }), { status: 200 });
  assert.deepEqual(await assistantStatus(noKey), { enabled: true, siteKey: null });
  const broken = async () => {
    throw new TypeError("offline");
  };
  assert.deepEqual(await assistantStatus(broken), { enabled: false, siteKey: null });

  const seen = [];
  const ok = async (url, init) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ outcome: "not_found" }), { status: 200 });
  };
  await askAssistant("How?", "en", ok, undefined, "tok-1");
  assert.deepEqual(JSON.parse(seen[0].init.body), {
    question: "How?",
    locale: "en",
    turnstileToken: "tok-1",
  });
  await askAssistant("How?", "en", ok);
  assert.equal("turnstileToken" in JSON.parse(seen[1].init.body), false);
});

test("the widget is Cloudflare's, for the docs-help action, and the page policy allows that one origin", () => {
  assert.equal(DOCS_TURNSTILE_ACTION, "docs-help");
  assert.equal(TURNSTILE_ORIGIN, "https://challenges.cloudflare.com");
  assert.ok(TURNSTILE_SCRIPT_URL.startsWith(`${TURNSTILE_ORIGIN}/turnstile/v0/`));
  assert.equal(turnstileLanguage("ar"), "ar");
  assert.equal(turnstileLanguage("de"), "auto");
  const directives = Object.fromEntries(
    CONTENT_SECURITY_POLICY.split("; ").map((d) => {
      const [name, ...values] = d.split(" ");
      return [name, values];
    }),
  );
  assert.ok(directives["script-src"].includes(TURNSTILE_ORIGIN));
  assert.deepEqual(directives["frame-src"], [TURNSTILE_ORIGIN]);
  // Nothing else is widened: data still goes to this site only.
  assert.deepEqual(directives["connect-src"], ["'self'"]);
  assert.deepEqual(directives["frame-ancestors"], ["'none'"]);
});
