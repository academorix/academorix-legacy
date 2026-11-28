// @vitest-environment jsdom
import SDK from "posthog-js/dist/array.full.no-external.js?raw";
import posthogPackage from "posthog-js/package.json";
import { describe, expect, it } from "vitest";

import { posthogWebAdapter, scrubPostHogUrls } from "../adapters/posthog-web";
import { createConsentStore } from "../core/consent";
import { ACADEMORIX_EVENTS } from "../core/events";
import { createAnalytics } from "../core/tracker";
import { posthogScriptLoader } from "./posthog-script";

/*
 * The real posthog-js build the console loads (`array.full.no-external.js` of the installed
 * posthog-js, which the console pins byte for byte) runs in jsdom behind the adapter, with the
 * network replaced: fetch, sendBeacon and XMLHttpRequest record each request instead of sending
 * it. This proves on the SDK's own requests what the fakes in posthog-script.test.ts assume:
 * nothing before consent, no search text or person id in any request, nothing after withdrawal,
 * and PostHog's storage gone (ACA-2643).
 */

const TOKEN = "phc_regression";
const INGESTION = "https://eu.i.posthog.com";

// What the page holds that must never reach PostHog: list search text, an athlete id in the path,
// a person id in the fragment, a user id in the referrer and a child's name in the title.
const PAGE = "/athletes/ath_7Qk2/medical?q=Reem+Haddad#per_3Lm";
const REFERRER = "https://search.example/results?q=Reem+Haddad&who=usr_reem";
const PERSONAL = ["Reem", "Haddad", "ath_7Qk2", "per_3Lm", "usr_reem"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The page's own window: Vitest's jsdom environment exposes the JSDOM instance as `jsdom`. Its
 * inline scripts run there, as in a browser, while the test's globals (document, storage,
 * location, cookies) are the same objects.
 */
function pageWindow(): Window {
  const dom: unknown = Reflect.get(globalThis, "jsdom");
  const page = isRecord(dom) ? dom.window : undefined;
  if (!isPageWindow(page)) throw new Error("not running in Vitest's jsdom environment");
  return page;
}

function isPageWindow(value: unknown): value is Window {
  return isRecord(value) && value.document === document;
}

interface Sent {
  url: string;
  body: unknown;
}

/** A request body as the server reads it: gzip unpacked, `data=<base64>` decoded. */
async function bodyText(body: unknown): Promise<string> {
  if (body === undefined || body === null) return "";
  if (typeof body === "string")
    return body.startsWith("data=") ? atob(decodeURIComponent(body.slice(5))) : body;
  let bytes: Uint8Array<ArrayBuffer>;
  if (body instanceof ArrayBuffer) bytes = new Uint8Array(body);
  else if (body instanceof Blob) bytes = new Uint8Array(await body.arrayBuffer());
  else
    throw new Error(`a request body the test cannot read: ${Object.prototype.toString.call(body)}`);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
  const gzip = new Response(bytes).body;
  if (!gzip) throw new Error("an empty gzip body");
  return new Response(gzip.pipeThrough(new DecompressionStream("gzip"))).text();
}

/** The Subresource Integrity value of the SDK's bytes, as the browser would compute it. */
async function integrityOf(text: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-384", new TextEncoder().encode(text)),
  );
  return `sha384-${btoa(String.fromCharCode(...digest))}`;
}

/** Replaces every way the page could reach the network with a recorder. */
function recordNetwork(win: Window): Sent[] {
  const sent: Sent[] = [];
  win.fetch = async (input, init) => {
    sent.push({ url: String(input), body: init?.body });
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  Object.defineProperty(win.navigator, "sendBeacon", {
    configurable: true,
    value: (url: string, body?: unknown) => {
      sent.push({ url, body });
      return true;
    },
  });
  class RecordingXhr {
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {}
    send(body?: unknown) {
      sent.push({ url: this.url, body });
    }
  }
  Object.defineProperty(win, "XMLHttpRequest", {
    configurable: true,
    writable: true,
    value: RecordingXhr,
  });
  return sent;
}

/** Every recorded request, address and body, as one readable text. */
async function readAll(sent: Sent[]): Promise<string> {
  const texts = await Promise.all(sent.map(async (s) => `${s.url}\n${await bodyText(s.body)}`));
  return texts.join("\n");
}

/** The events in the recorded ingestion requests, as PostHog would receive them. */
async function capturedEvents(sent: Sent[]): Promise<Record<string, unknown>[]> {
  const events: Record<string, unknown>[] = [];
  for (const { url, body } of sent) {
    if (!url.startsWith(`${INGESTION}/e/`)) continue;
    const parsed: unknown = JSON.parse(await bodyText(body));
    const batch = isRecord(parsed) ? parsed.batch : parsed;
    for (const e of Array.isArray(batch) ? batch : [batch]) if (isRecord(e)) events.push(e);
  }
  return events;
}

function propertiesOf(events: Record<string, unknown>[], name: string): Record<string, unknown> {
  const props = events.find((e) => e.event === name)?.properties;
  if (!isRecord(props)) throw new Error(`no "${name}" event was sent`);
  return props;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits until `ready` or `ms` passed; the assertions after it say what was missing. */
async function until(ready: () => boolean | Promise<boolean>, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ready()) && Date.now() < end) await wait(50);
}

/** PostHog's queue flushes every 3 s: a quiet period longer than that means nothing was queued. */
const FLUSH_MS = 3600;

const storageKeys = (storage: Storage) => Object.keys(storage).filter((k) => k.includes("ph_"));

describe("the real posthog-js build behind the adapter (ACA-2643)", () => {
  it("loads nothing before consent, sends no personal data, sends nothing after withdrawal", async () => {
    const win = pageWindow();
    win.history.replaceState(null, "", PAGE);
    Object.defineProperty(document, "referrer", { configurable: true, value: REFERRER });
    document.title = "Reem Haddad · Medical · Academorix";
    const sent = recordNetwork(win);

    let loads = 0;
    const consent = createConsentStore();
    const analytics = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [
        posthogWebAdapter({
          apiKey: TOKEN,
          apiHost: INGESTION,
          load: posthogScriptLoader({
            src: `https://eu-assets.i.posthog.com/static/${posthogPackage.version}/array.full.no-external.js`,
            integrity: await integrityOf(SDK),
            // Stands for the browser running the integrity-checked <script>: the same bytes run
            // as an inline script in the page, then the tag goes so the page's script count
            // shows whether the SDK added any script of its own.
            appendScript: async () => {
              loads += 1;
              const script = document.createElement("script");
              script.textContent = SDK;
              document.head.append(script);
              script.remove();
            },
            readGlobal: () => Reflect.get(win, "posthog"),
          }),
          externalScripts: false,
        }),
      ],
      consent,
    });

    // Unanswered, then refused: no code, no request, no storage.
    analytics.track("click", { target: "nav.home" });
    analytics.page("/athletes/ath_7Qk2/medical");
    analytics.identify("usr_reem", "staff");
    await wait(50);
    consent.dispatch({ type: "reject_all" });
    analytics.track("click", { target: "nav.home" });
    await wait(50);
    expect(loads).toBe(0);
    expect(sent).toEqual([]);
    expect(Reflect.get(win, "posthog")).toBeUndefined();
    expect(Object.keys(localStorage)).toEqual([]);
    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(document.cookie).toBe("");

    // Allowed: the SDK runs once and only catalogued, scrubbed events go to the ingestion host.
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    analytics.page("/athletes/ath_7Qk2/medical");
    await until(async () => (await capturedEvents(sent)).length >= 2);
    expect(loads).toBe(1);
    expect(document.querySelectorAll("script")).toHaveLength(0);
    // Event ingestion only: no flags, no remote config, no further script.
    expect(sent.map((s) => s.url).filter((url) => !url.startsWith(`${INGESTION}/e/`))).toEqual([]);
    const afterConsent = await readAll(sent);
    for (const value of PERSONAL) expect(afterConsent).not.toContain(value);
    const events = await capturedEvents(sent);
    expect(events.map((e) => e.event).sort()).toEqual(["click", "page_view"]);
    const click = propertiesOf(events, "click");
    expect(click).toMatchObject({
      target: "nav.home",
      $current_url: "http://localhost:3000/athletes/:id/medical",
      $pathname: "/athletes/:id/medical",
      $referrer: "https://search.example/results",
      $session_entry_url: "http://localhost:3000/athletes/:id/medical",
      $session_entry_referrer: "https://search.example/results",
      $session_entry_pathname: "/athletes/:id/medical",
    });
    expect(propertiesOf(events, "page_view").path).toBe("/athletes/:id/medical");

    // Withdrawn: not one more request, and PostHog's cookie and storage are gone. What stays is
    // posthog-js's opt-out marker, which keeps it from sending in this tab.
    const before = sent.length;
    consent.dispatch({ type: "withdraw" });
    analytics.track("click", { target: "nav.athletes" });
    analytics.page("/settings");
    await wait(FLUSH_MS);
    expect(sent.slice(before)).toEqual([]);
    expect(storageKeys(localStorage)).toEqual([`__ph_opt_in_out_${TOKEN}`]);
    expect(storageKeys(sessionStorage)).toEqual([]);
    expect(document.cookie).not.toContain("ph_");

    // A new yes in the same tab sends again, from the SDK already loaded.
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.athletes" });
    await until(() => sent.length > before);
    expect(loads).toBe(1);
    const afterRegrant = await readAll(sent);
    for (const value of PERSONAL) expect(afterRegrant).not.toContain(value);
  }, 30_000);
});

describe("scrubPostHogUrls", () => {
  it("scrubs every URL-shaped property, the session-entry and previous-page ones included", () => {
    const url = "https://console.example.test/athletes/ath_1/medical?q=Reem#per_2";
    const event = scrubPostHogUrls({
      uuid: "u",
      event: "click",
      properties: {
        $current_url: url,
        $pathname: "/athletes/ath_1/medical",
        $referrer: url,
        $session_entry_url: url,
        $session_entry_referrer: url,
        $session_entry_pathname: "/athletes/ath_1/medical",
        $prev_pageview_pathname: "/athletes/ath_1",
        $initial_pathname: "/athletes/ath_1?q=Reem",
        $initial_referrer: "$direct",
        $set_once: { $initial_current_url: url },
        target: "nav.home",
      },
      $set: { $current_url: url },
      $set_once: { $initial_referrer: url },
    });
    const all = JSON.stringify(event);
    for (const value of ["Reem", "ath_1", "per_2", "?"]) expect(all).not.toContain(value);
    expect(event?.properties).toMatchObject({
      $session_entry_url: "https://console.example.test/athletes/:id/medical",
      $prev_pageview_pathname: "/athletes/:id",
      $initial_pathname: "/athletes/:id",
      $initial_referrer: "$direct",
      target: "nav.home",
    });
  });
});
