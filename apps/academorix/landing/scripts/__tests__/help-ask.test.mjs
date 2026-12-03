/*
 * The site assistant's two calls (src/components/land/help-chat/ask.ts): every answer the panel can
 * be in comes from `askHelp` / `helpEnabled`, so the mapping from the route's reply to a state
 * (answer, limited, off, error) is pinned here with a stubbed `fetch`. No network is used.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";

const { askHelp, helpEnabled, helpStatus, readSiteKey, HELP_OPEN_EVENT } =
  await import("../../src/components/land/help-chat/ask.ts");
const { HELP_TURNSTILE_ACTION, TURNSTILE_SCRIPT_URL, turnstileToken, contactSiteKey } =
  await import("../../src/components/land/help-chat/turnstile.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Stubs `fetch` with a reply of `status` and a JSON `body` (or a body that is not JSON). */
function reply(status, body, calls = []) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (body === undefined) throw new SyntaxError("Unexpected end of JSON input");
        return body;
      },
    };
  };
  return calls;
}

describe("askHelp", () => {
  it("posts the question and language, with no cache and no credentials of its own", async () => {
    const calls = reply(200, { answer: "Yes.", local: false, aiGenerated: true });
    await askHelp("Is there a free plan?", "en");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/help");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.cache, "no-store");
    assert.deepEqual(JSON.parse(calls[0].init.body), {
      question: "Is there a free plan?",
      locale: "en",
    });
  });

  it("is an answer when the reply carries text, keeping the local and AI flags", async () => {
    reply(200, { answer: "Plans start free.", local: false, aiGenerated: true });
    assert.deepEqual(await askHelp("q", "en"), {
      kind: "answer",
      answer: { answer: "Plans start free.", local: false, aiGenerated: true },
    });
    reply(200, { answer: "Please ask the academy.", local: true });
    const local = await askHelp("q", "en");
    assert.equal(local.kind, "answer");
    assert.equal(local.answer.local, true);
    assert.equal(local.answer.aiGenerated, false, "a missing flag is never read as AI generated");
  });

  it("is limited on a 429 or the resource_exhausted code", async () => {
    reply(429, {});
    assert.deepEqual(await askHelp("q", "en"), { kind: "limited" });
    reply(200, { code: "resource_exhausted" });
    assert.deepEqual(await askHelp("q", "en"), { kind: "limited" });
  });

  it("is off on a 404 or the not_found code", async () => {
    reply(404, {});
    assert.deepEqual(await askHelp("q", "en"), { kind: "off" });
    reply(200, { code: "not_found" });
    assert.deepEqual(await askHelp("q", "en"), { kind: "off" });
  });

  it("is an error for an unavailable backend, an empty or wrong-typed answer, and a reply that is not JSON", async () => {
    reply(503, { answer: "ignored" });
    assert.deepEqual(await askHelp("q", "en"), { kind: "error" });
    reply(200, { answer: "   " });
    assert.deepEqual(await askHelp("q", "en"), { kind: "error" });
    reply(200, { answer: 42 });
    assert.deepEqual(await askHelp("q", "en"), { kind: "error" });
    reply(200, undefined);
    assert.deepEqual(await askHelp("q", "en"), { kind: "error" });
  });

  it("is an error, never a throw, when the network fails", async () => {
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    assert.deepEqual(await askHelp("q", "en"), { kind: "error" });
  });

  it("checks the limit before the answer: a 429 with text is still limited", async () => {
    reply(429, { answer: "text" });
    assert.deepEqual(await askHelp("q", "en"), { kind: "limited" });
  });
});

describe("helpEnabled", () => {
  it("is true only for a good reply that says enabled: true", async () => {
    reply(200, { enabled: true });
    assert.equal(await helpEnabled(), true);
    reply(200, { enabled: "true" });
    assert.equal(await helpEnabled(), false);
    reply(200, { enabled: false });
    assert.equal(await helpEnabled(), false);
    reply(503, { enabled: true });
    assert.equal(await helpEnabled(), false);
    reply(200, undefined);
    assert.equal(await helpEnabled(), false);
  });

  it("is false when the network fails or the call is aborted, so no launcher is drawn", async () => {
    globalThis.fetch = async () => {
      throw new DOMException("aborted", "AbortError");
    };
    assert.equal(await helpEnabled(new AbortController().signal), false);
  });

  it("asks without caching and passes the abort signal on", async () => {
    const calls = reply(200, { enabled: true });
    const ctl = new AbortController();
    await helpEnabled(ctl.signal);
    assert.equal(calls[0].init.cache, "no-store");
    assert.equal(calls[0].init.signal, ctl.signal);
  });
});

describe("Cloudflare Turnstile (ACA-2952)", () => {
  const SITE = "0x4AAAAAAAtestSiteKey00"; // shape only: not a real key

  it("sends no token field while the backend does not ask for the check", async () => {
    const calls = reply(200, { answer: "Yes.", local: false, aiGenerated: true });
    await askHelp("q", "en");
    assert.equal("turnstileToken" in JSON.parse(calls[0].init.body), false);
  });

  it("sends the single-use token with the question while it does", async () => {
    const calls = reply(200, { answer: "Yes.", local: false, aiGenerated: true });
    await askHelp("q", "ar", "tok-1");
    assert.deepEqual(JSON.parse(calls[0].init.body), {
      question: "q",
      locale: "ar",
      turnstileToken: "tok-1",
    });
  });

  it("reads the site key only from an enabled status, and only in Cloudflare's shape", async () => {
    reply(200, { enabled: true, turnstileSiteKey: SITE });
    assert.deepEqual(await helpStatus(), { enabled: true, siteKey: SITE });
    reply(200, { enabled: true });
    assert.deepEqual(await helpStatus(), { enabled: true, siteKey: null });
    reply(200, { enabled: false, turnstileSiteKey: SITE });
    assert.deepEqual(await helpStatus(), { enabled: false, siteKey: null });
    reply(200, { enabled: true, turnstileSiteKey: '"><script>' });
    assert.deepEqual(await helpStatus(), { enabled: true, siteKey: null });
    assert.equal(readSiteKey(42), null);
  });

  it("renders with the action the backend checks, from Cloudflare's own script", () => {
    assert.equal(HELP_TURNSTILE_ACTION, "public-help");
    assert.ok(TURNSTILE_SCRIPT_URL.startsWith("https://challenges.cloudflare.com/turnstile/v0/"));
  });
});

describe("HELP_OPEN_EVENT", () => {
  it("is the string the Ask buttons dispatch", () => {
    assert.equal(HELP_OPEN_EVENT, "academorix:help-open");
  });

  it("matches the copy the company page's Ask button keeps (the two cannot drift)", () => {
    const button = readFileSync(
      new URL("../../src/components/land/sections/company/ask-button.tsx", import.meta.url),
      "utf8",
    );
    assert.ok(button.includes(`HELP_OPEN_EVENT = "${HELP_OPEN_EVENT}"`));
  });
});

/*
 * ACA-2793 (CTO ruling 2 Dec): the Turnstile script is the one third-party script on the site. It is
 * strictly necessary (abuse protection on a form), so it is outside the analytics consent gate; the
 * conditions are that it is only ever Cloudflare's, only fetched when a question is asked with a site
 * key the backend handed over, and never at page load. A fake `window` / `document` records what the
 * loader does; nothing leaves the process. Order matters: the loader caches a successful load.
 */
describe("Turnstile loader", () => {
  const realWindow = globalThis.window;
  const realDocument = globalThis.document;
  let appended;
  let rendered;
  let removed;
  /** How the next appended script answers: "load" (window.turnstile appears) or "error". */
  let outcome;

  function install() {
    appended = [];
    rendered = [];
    removed = [];
    outcome = "load";
    const api = {
      render(box, options) {
        rendered.push({ box, options });
        setTimeout(() => options.callback("tok-1"), 0);
        return `w${rendered.length}`;
      },
      remove(id) {
        removed.push(id);
      },
    };
    globalThis.window = { setTimeout, clearTimeout, turnstile: undefined };
    globalThis.document = {
      createElement: (tag) => {
        const listeners = {};
        return { tag, listeners, addEventListener: (e, f) => (listeners[e] = f), remove() {} };
      },
      head: {
        append(script) {
          appended.push(script);
          queueMicrotask(() => {
            if (outcome === "load") globalThis.window.turnstile = api;
            script.listeners[outcome]();
          });
        },
      },
    };
  }
  afterEach(() => {
    globalThis.window = realWindow;
    globalThis.document = realDocument;
  });

  it("the script URL is Cloudflare's challenge host only, over https", () => {
    const u = new URL(TURNSTILE_SCRIPT_URL);
    assert.equal(u.protocol, "https:");
    assert.equal(u.hostname, "challenges.cloudflare.com");
  });

  it("importing it and asking for no key loads no script (page load, no site key)", async () => {
    install();
    reply(200, { enabled: true });
    assert.equal(await contactSiteKey(), null, "no key from the backend means no key");
    reply(500, {});
    assert.equal(await contactSiteKey(), null);
    reply(200, { turnstileSiteKey: "x" });
    assert.equal(await contactSiteKey(), null, "a malformed key is no key");
    assert.equal(readSiteKey(undefined), null);
    assert.equal(appended.length, 0, "nothing was appended to the page");
  });

  it("fails closed when Cloudflare's script is blocked: no token, nothing left behind", async () => {
    install();
    outcome = "error";
    const box = {};
    assert.equal(await turnstileToken({ siteKey: "0x4AAAAAAA1234", box, locale: "en" }), null);
    assert.equal(appended.length, 1);
    assert.equal(rendered.length, 0, "no widget without the script");
  });

  it("with a site key the first question fetches Cloudflare's script once and gets a token", async () => {
    install();
    assert.equal(appended.length, 0, "not before the first question");
    const box = {};
    const token = await turnstileToken({ siteKey: "0x4AAAAAAA1234", box, locale: "ar" });
    assert.equal(token, "tok-1");
    assert.equal(appended.length, 1);
    assert.equal(appended[0].tag, "script");
    assert.equal(appended[0].src, TURNSTILE_SCRIPT_URL);
    assert.equal(rendered[0].options.action, HELP_TURNSTILE_ACTION);
    assert.equal(rendered[0].options.language, "ar");
    assert.equal(rendered[0].options.sitekey, "0x4AAAAAAA1234");
    assert.deepEqual(removed, ["w1"], "the widget is removed once it answered");
    // The second question reuses the loaded script: no second script, a fresh widget.
    assert.equal(await turnstileToken({ siteKey: "0x4AAAAAAA1234", box, locale: "en" }), "tok-1");
    assert.equal(appended.length, 1);
    assert.equal(rendered.length, 2);
  });
});
