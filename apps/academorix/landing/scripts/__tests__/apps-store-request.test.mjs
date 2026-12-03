/**
 * Request an app from the Apps store (ACA-2607, HIGH: tenant isolation; board AppsStoreRequest;
 * apps/academorix/docs/src/internal/standards/ui.md "Request an app"). The store's route hands a request to the support service:
 * a signed-in visitor's with their session cookie only (the server takes the user and the academy from
 * the session), a signed-out one's with no cookie at all; neither ever names a tenant. The dialog opens
 * from the empty search (with the typed name), the header, the footer, the slab and `#request`; its
 * words exist in English, Arabic and Russian; the mail link to hello@ is gone.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(WEB, path), "utf8");

const {
  EDGE_PROOF_HEADER,
  MEMBER_PATH,
  PUBLIC_PATH,
  STORE_REQUEST_EVENT,
  STORE_REQUEST_HREF,
  STORE_REQUEST_ROUTE,
  answerOf,
  fieldErrors,
  memberCall,
  parseStoreRequest,
  publicCall,
  sessionContextOf,
  sessionCookies,
  storeRequestOpening,
  storeRequestOpeningOf,
} = await import("../../src/functions/apps-store/request.function.ts");
const { DOCS } =
  await import("../../src/constants/marketing/content/docs/land/apps-store.constant.ts");
const storeHome = DOCS[0].sections.find((s) => s._type === "appsStoreHome");
const { STRINGS: AR } =
  await import("../../src/constants/marketing/content/ar/land/apps-store.constant.ts");
const { STRINGS: RU } =
  await import("../../src/constants/marketing/content/ru/land/apps-store.constant.ts");

const ORIGIN = "https://api.academorix.test";
const valid = {
  tool: "Zoom",
  purpose: "Online sessions for our swimmers in the off season.",
  email: "hessa@bluewave.example",
  source: "search",
  locale: "en",
};
const WORDS = ["email", "locale", "purpose", "source", "tool"];

describe("parseStoreRequest: what the dialog may send", () => {
  it("takes the board's Zoom request, with the academy kept by default", () => {
    const r = parseStoreRequest({ ...valid, idempotencyKey: "store-request-abcdef12" });
    assert.equal(r.kind, "request");
    assert.deepEqual(r.request, valid);
    assert.equal(r.withAcademy, true);
    assert.equal(r.idempotencyKey, "store-request-abcdef12");
  });

  it("drops a tenant, user or academy id the client added: only the five words survive", () => {
    const r = parseStoreRequest({
      ...valid,
      tenantId: "ten_01hzx0000000000000000000aa",
      tenantID: "ten_01hzx0000000000000000000aa",
      userId: "usr_01hzx0000000000000000000aa",
      academy: "Another Academy",
    });
    assert.equal(r.kind, "request");
    assert.deepEqual(Object.keys(r.request).sort(), WORDS);
  });

  it("leaves the academy off only on an explicit false", () => {
    assert.equal(parseStoreRequest({ ...valid, withAcademy: false }).withAcademy, false);
    assert.equal(parseStoreRequest({ ...valid, withAcademy: "false" }).withAcademy, true);
    assert.equal(parseStoreRequest({ ...valid }).withAcademy, true);
  });

  it("names the fields the shared rule refuses", () => {
    const r = parseStoreRequest({
      tool: "Z",
      purpose: "x",
      email: "nope",
      source: "x",
      locale: "de",
    });
    assert.deepEqual(r, {
      kind: "invalid",
      problems: ["tool", "purpose", "email", "source", "locale"],
    });
    assert.deepEqual(fieldErrors(["tool", "email"]), { tool: "tool", email: "email" });
    assert.equal(parseStoreRequest(null).kind, "invalid");
    assert.equal(parseStoreRequest("Zoom").kind, "invalid");
  });

  it("a filled honeypot is a trap: answered, never forwarded", () => {
    assert.deepEqual(parseStoreRequest({ ...valid, website: "https://spam.example" }), {
      kind: "trap",
    });
    assert.equal(parseStoreRequest({ ...valid, website: "  " }).kind, "request");
  });

  it("makes a key when the dialog's is missing or malformed", () => {
    const r = parseStoreRequest({ ...valid, idempotencyKey: "bad key!" });
    assert.match(r.idempotencyKey, /^[A-Za-z0-9_.:-]{8,128}$/);
    assert.notEqual(r.idempotencyKey, "bad key!");
  });
});

describe("the support service's two doors", () => {
  const parsed = parseStoreRequest({ ...valid, idempotencyKey: "store-request-abcdef12" });

  it("member: the session cookie and the key; the words and withAcademy; never a tenant", () => {
    const call = memberCall(ORIGIN, parsed, "better-auth.session_token=s1", {});
    assert.equal(call.url, `${ORIGIN}${MEMBER_PATH}`);
    assert.equal(MEMBER_PATH, "/support/app-requests");
    assert.equal(call.headers.Cookie, "better-auth.session_token=s1");
    assert.equal(call.headers["Idempotency-Key"], "store-request-abcdef12");
    assert.deepEqual(Object.keys(call.body).sort(), [...WORDS, "withAcademy"].sort());
    assert.ok(!JSON.stringify(call).includes("ten_"));
    assert.ok(!Object.keys(call.headers).some((h) => /tenant/i.test(h)));
    // No edge headers given: none sent (the backend then counts the connection).
    assert.equal(call.headers["X-Forwarded-For"], undefined);
    assert.equal(call.headers[EDGE_PROOF_HEADER], undefined);
  });

  it("member: our Worker's proof and the visitor's address go along, so members don't share one bucket", () => {
    // What `edgeForwardHeaders()` gives behind Cloudflare with the binding set.
    const forward = { "X-Forwarded-For": "198.51.100.7", [EDGE_PROOF_HEADER]: "p".repeat(40) };
    const call = memberCall(ORIGIN, parsed, "better-auth.session_token=s1", forward);
    assert.equal(call.headers[EDGE_PROOF_HEADER], "p".repeat(40));
    assert.equal(call.headers["X-Forwarded-For"], "198.51.100.7");
    assert.equal(call.headers.Cookie, "better-auth.session_token=s1");
    assert.equal(call.headers["Idempotency-Key"], "store-request-abcdef12");
    // Only the two edge headers are taken: a forward map can never swap the cookie or name a tenant.
    const sneaky = memberCall(ORIGIN, parsed, "better-auth.session_token=s1", {
      ...forward,
      Cookie: "better-auth.session_token=other",
      "X-Tenant-Hint": "ten_01hzx0000000000000000000aa",
    });
    assert.equal(sneaky.headers.Cookie, "better-auth.session_token=s1");
    assert.equal(sneaky.headers["X-Tenant-Hint"], undefined);
    assert.deepEqual(
      Object.keys(sneaky.headers).sort(),
      ["Content-Type", "Cookie", EDGE_PROOF_HEADER, "Idempotency-Key", "X-Forwarded-For"].sort(),
    );
  });

  it("the route sends edgeForwardHeaders() on the member call and never reads a client X-Forwarded-For", () => {
    const route = read("src/app/api/apps-store/request/route.ts");
    assert.match(
      route,
      /import \{ edgeForwardHeaders \} from "@\/src\/functions\/edge-headers\.function";/,
    );
    assert.match(route, /memberCall\(origin, parsed, cookie, await edgeForwardHeaders\(\)\)/);
    assert.doesNotMatch(route, /headers\.get\("x-forwarded-for"\)/i);
  });

  it("signed out: no cookie, the words only", () => {
    const call = publicCall(ORIGIN, parsed.request, "203.0.113.9", undefined);
    assert.equal(call.url, `${ORIGIN}${PUBLIC_PATH}`);
    assert.equal(PUBLIC_PATH, "/public/support/app-requests");
    assert.equal(call.headers.Cookie, undefined);
    assert.deepEqual(Object.keys(call.body).sort(), WORDS);
    // Without our Worker's proof, no forwarded address: the backend counts the connection instead.
    assert.equal(call.headers["X-Forwarded-For"], undefined);
    assert.equal(call.headers[EDGE_PROOF_HEADER], undefined);
  });

  it("signed out with our Worker's proof: the visitor's address goes along for the limit", () => {
    const call = publicCall(ORIGIN, parsed.request, "203.0.113.9", "p".repeat(40));
    assert.equal(call.headers[EDGE_PROOF_HEADER], "p".repeat(40));
    assert.equal(call.headers["X-Forwarded-For"], "203.0.113.9");
    const unknown = publicCall(ORIGIN, parsed.request, "unknown", "p".repeat(40));
    assert.equal(unknown.headers["X-Forwarded-For"], undefined);
  });

  it("only the session cookies travel, never the visitor's other cookies", () => {
    assert.equal(sessionCookies(null), null);
    assert.equal(sessionCookies("ph_consent=1; _ga=GA1.2"), null);
    assert.equal(
      sessionCookies("_ga=GA1; __Secure-better-auth.session_token=abc; theme=dark"),
      "__Secure-better-auth.session_token=abc",
    );
    assert.equal(
      sessionCookies("better-auth.session_token=a; better-auth.session_data=b; x=y"),
      "better-auth.session_token=a; better-auth.session_data=b",
    );
    assert.equal(sessionCookies("evil.better-auth.session_token=a"), null);
  });
});

describe("answers as the dialog reads them", () => {
  it("sent, with the reference", () => {
    assert.deepEqual(answerOf(200, { reference: "AR-0192F3A4" }, null), {
      status: 200,
      body: { ok: true, reference: "AR-0192F3A4" },
    });
  });

  it("rate limited: 429 with a wait", () => {
    assert.deepEqual(answerOf(429, {}, 120), {
      status: 429,
      body: { error: "rate_limited" },
      retryAfter: 120,
    });
    assert.equal(answerOf(429, {}, null).retryAfter, 60);
  });

  it("refused, closed or failed: never the backend's words", () => {
    assert.equal(answerOf(400, { message: "check these fields: email" }, null).status, 400);
    assert.deepEqual(answerOf(404, {}, null).body, { error: "unavailable" });
    assert.deepEqual(answerOf(500, { message: "boom" }, null).body, { error: "delivery_failed" });
    assert.deepEqual(answerOf(403, {}, null).body, { error: "delivery_failed" });
  });
});

describe("the session the dialog shows: a name, never an id the request carries", () => {
  const me = {
    user: { email: "hessa@bluewave.example" },
    activeTenantId: "ten_a",
    memberships: [
      { tenant: { id: "ten_b", name: "Other Academy" } },
      { tenant: { id: "ten_a", name: "Blue Wave Swim School" } },
    ],
  };

  it("the account's email and the active academy's name", () => {
    assert.deepEqual(sessionContextOf(me), {
      signedIn: true,
      email: "hessa@bluewave.example",
      academy: "Blue Wave Swim School",
    });
  });

  it("no active academy: the email only", () => {
    assert.deepEqual(sessionContextOf({ ...me, activeTenantId: null }), {
      signedIn: true,
      email: "hessa@bluewave.example",
      academy: null,
    });
  });

  it("anything else reads as signed out", () => {
    for (const v of [null, "x", {}, { memberships: [] }])
      assert.deepEqual(sessionContextOf(v), { signedIn: false });
  });
});

describe("where a request says it came from (ACA-2605, r4)", () => {
  it("the empty search's typed name is a search; a bare opening is the store", () => {
    assert.deepEqual(storeRequestOpening("Zoom"), { tool: "Zoom", source: "search" });
    assert.deepEqual(storeRequestOpening(), { tool: "", source: "store" });
    assert.deepEqual(storeRequestOpening(""), { tool: "", source: "store" });
  });

  it("an Ask for a paid app fills the app's name and says the store, never a search", () => {
    assert.deepEqual(storeRequestOpening("Own domain", "store"), {
      tool: "Own domain",
      source: "store",
    });
    // What the route then accepts and the support service files: the store, not an empty search.
    const r = parseStoreRequest({
      ...valid,
      ...storeRequestOpening("Own domain", "store"),
      idempotencyKey: "store-request-abcdef12",
    });
    assert.equal(r.kind, "request");
    assert.equal(r.request.source, "store");
    assert.equal(r.request.tool, "Own domain");
  });

  it("an event's detail is read back without trusting its shape", () => {
    assert.deepEqual(storeRequestOpeningOf({ tool: "Own domain", source: "store" }), {
      tool: "Own domain",
      source: "store",
    });
    assert.deepEqual(storeRequestOpeningOf({ tool: "Zoom" }), { tool: "Zoom", source: "search" });
    assert.deepEqual(storeRequestOpeningOf({ tool: "Zoom", source: "admin" }), {
      tool: "Zoom",
      source: "search",
    });
    assert.deepEqual(storeRequestOpeningOf({ tool: 7, source: "store" }), {
      tool: "",
      source: "store",
    });
    for (const v of [null, undefined, "Zoom", 3, {}])
      assert.deepEqual(storeRequestOpeningOf(v), { tool: "", source: "store" });
  });

  it("the dialog takes its source from the opening; Ask passes the store; links open bare", () => {
    const dialog = read("src/components/land/sections/apps-store/request-dialog.tsx");
    const ask = /export function StoreAskButton[\s\S]*?\n}\n/.exec(dialog)?.[0] ?? "";
    assert.match(ask, /onPress=\{\(\) => openStoreRequest\(tool, "store"\)\}/);
    assert.match(dialog, /detail: StoreRequestOpening = storeRequestOpening\(tool, source\)/);
    assert.match(dialog, /useCallback\(\(\{ tool, source: from \}: StoreRequestOpening\) => \{/);
    assert.match(dialog, /setSource\(from\);/);
    assert.doesNotMatch(dialog, /setSource\(tool \?/, "the source is never guessed from the tool");
    assert.match(dialog, /open\(openingOf\(e\)\)/);
    assert.equal(dialog.match(/open\(storeRequestOpening\(\)\);/g)?.length, 2);
  });
});

describe("the route, the dialog and the store's ways in", () => {
  const route = read("src/app/api/apps-store/request/route.ts");
  const dialog = read("src/components/land/sections/apps-store/request-dialog.tsx");
  const search = read("src/components/land/sections/apps-store/store-search.tsx");
  const chrome = read("src/components/land/sections/apps-store/chrome.tsx");
  const home = read("src/components/land/sections/apps-store/home.tsx");

  it("the route answers GET (the session) and POST (the request) and closes with the store", () => {
    assert.match(route, /export async function GET\(/);
    assert.match(route, /export async function POST\(/);
    assert.match(route, /storeOpen\(process\.env\.NEXT_PUBLIC_APP_ENV\)/);
    assert.match(route, /redirect: "manual"/);
    assert.equal(STORE_REQUEST_ROUTE, "/api/apps-store/request");
  });

  it("the dialog checks with the shared rule and posts to the store's route only", () => {
    assert.match(dialog, /checkAppRequest\(/);
    assert.match(dialog, /postForm\(STORE_REQUEST_ROUTE/);
    assert.ok(
      !/tenant/i.test(dialog.replace(/\/\*[\s\S]*?\*\//g, "")),
      "the dialog never names a tenant",
    );
    assert.ok(!/analytics|track\(/.test(dialog.replace(/\/\*[\s\S]*?\*\//g, "")), "no analytics");
    assert.match(dialog, /placement="auto"/, "a bottom sheet on phones");
    assert.match(dialog, /withAcademy/);
  });

  it("the empty search opens the dialog with the typed name; the other ways open it empty", () => {
    assert.match(search, /openStoreRequest\(tool\)/);
    assert.match(search, /name="apps-and-plans"/);
    assert.match(search, /words\.empty\.browse/);
    assert.match(chrome, /href=\{STORE_REQUEST_HREF\}/);
    assert.match(chrome, /<StoreRequestDialog words=\{request\.dialog\} \/>/);
    assert.match(home, /const requestHref = STORE_REQUEST_HREF;/);
    assert.equal(STORE_REQUEST_HREF, "#request");
    assert.equal(STORE_REQUEST_EVENT, "as:request");
  });

  it("no mail link to hello@ is left in the store", () => {
    for (const f of [
      "src/components/land/sections/apps-store/store-search.tsx",
      "src/components/land/sections/apps-store/chrome.tsx",
      "src/components/land/sections/apps-store/home.tsx",
      "src/components/land/sections/apps-store/category.tsx",
      "src/components/land/sections/apps-store/app-page.tsx",
      "src/functions/apps-store/search.function.ts",
    ])
      assert.ok(!/mailto:|requestHrefFor|requestWithName/.test(read(f)), f);
    assert.equal(storeHome.request.action.href, "#request");
  });
});

describe("the dialog's words, in English, Arabic and Russian", () => {
  const dialog = storeHome.request.dialog;
  const strings = [
    ...Object.entries(dialog)
      .filter(([, v]) => typeof v === "string")
      .map(([, v]) => v),
    ...Object.values(dialog.errors),
    storeHome.search.empty.browse,
  ];

  it("the board's words", () => {
    assert.equal(dialog.title, "Request an app");
    assert.equal(dialog.tool, "Which tool?");
    assert.equal(dialog.purpose, "What should it do?");
    assert.equal(dialog.email, "Your email, to answer");
    assert.equal(dialog.emailHint, "Used only to answer this request.");
    assert.equal(dialog.academy, "Academy, from your session: {academy}");
    assert.equal(dialog.send, "Send the request");
    assert.equal(storeHome.search.empty.browse, "Or browse by category");
  });

  it("every one has an Arabic and a Russian translation that keeps its tokens", async () => {
    const dict = (lang) => JSON.parse(read(`public/i18n/${lang}.json`)).strings;
    const ar = { ...dict("ar"), ...AR };
    const ru = { ...dict("ru"), ...RU };
    for (const s of strings) {
      for (const [lang, d] of [
        ["ar", ar],
        ["ru", ru],
      ]) {
        assert.ok(typeof d[s] === "string" && d[s].length > 0, `${lang}: ${s}`);
        for (const token of s.match(/\{[a-z]+\}/g) ?? [])
          assert.ok(d[s].includes(token), `${lang} ${token}: ${s}`);
      }
    }
  });
});
