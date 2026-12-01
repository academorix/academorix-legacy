// @vitest-environment jsdom
import SDK from "posthog-js/dist/array.full.no-external.js?raw";
import posthogPackage from "posthog-js/package.json";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadPostHogModule } from "../adapters/posthog-module";
import {
  posthogWebAdapter,
  scrubPostHogUrls,
  type PostHogWebClient,
} from "../adapters/posthog-web";
import { createConsentStore } from "../core/consent";
import { ACADEMORIX_EVENTS } from "../core/events";
import { normalizeUrl, REDACTED } from "../core/redact";
import { createAnalytics } from "../core/tracker";
import { posthogScriptLoader } from "./posthog-script";

/*
 * The real posthog-js build the console loads (`array.full.no-external.js` of the installed
 * posthog-js, which the console pins byte for byte) runs in jsdom behind the adapter, with the
 * network replaced: fetch, sendBeacon and XMLHttpRequest record each request instead of sending
 * it. This proves on the SDK's own requests what the fakes in posthog-script.test.ts assume:
 * nothing before consent, no search text, invite code or person id in any request, nothing after
 * withdrawal (retries included), no session replay, and PostHog's storage gone (ACA-2643).
 */

const TOKEN = "phc_regression";
const INGESTION = "https://eu.i.posthog.com";
const SDK_SRC = `https://eu-assets.i.posthog.com/static/${posthogPackage.version}/array.full.no-external.js`;

// What the page holds that must never reach PostHog: list search text, an athlete id in the path,
// a person id in the fragment, a user id in the referrer and a child's name in the title.
const PAGE = "/athletes/ath_7Qk2/medical?q=Reem+Haddad#per_3Lm";
const REFERRER = "https://search.example/results?q=Reem+Haddad&who=usr_reem";
const PERSONAL = ["Reem", "Haddad", "ath_7Qk2", "per_3Lm", "usr_reem"];

// A staff invite link: the code is a credential (ACA-2144).
const INVITE_CODE = "Kq7mPzR4xW";

// A record link (spec 056 §16): `/r/<display id>` or `/r/<QR token>`, an rqr id and its signature.
const DISPLAY_ID = "ATH-000123";
const QR_TOKEN = "rqr_7Qk2mPz.Hc3u_9-xYzAbCdEfGhIjKlMnOpQrStUvWxYz0123456789a";

/** Longer than every posthog-js timer that could send: its 3 s retry poll and first backoffs. */
const QUIET_MS = 35_000;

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

/**
 * How the recorded `fetch` answers: `ok` (200), `fail` (a network error, as when offline or
 * blocked) or `hold` (no answer until the test fails it with `failHeld`).
 */
type FetchMode = "ok" | "fail" | "hold";

interface Network {
  sent: Sent[];
  mode: FetchMode;
  held: (() => void)[];
}

/** What a test changed on the realm's globals, put back after each test. */
const undo: (() => void)[] = [];

/** Sets `target[key]` for this test only. */
function override(target: object, key: string, value: unknown): void {
  const previous = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  undo.push(() => {
    if (previous) Object.defineProperty(target, key, previous);
    else Reflect.deleteProperty(target, key);
  });
}

/**
 * Replaces every way the page could reach the network with a recorder: on the page's window,
 * where PostHog's script build runs, and on the test realm's globals, where the npm module build
 * (the landing's) runs.
 */
function recordNetwork(win: Window): Network {
  const net: Network = { sent: [], mode: "ok", held: [] };
  const fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    net.sent.push({ url: String(input), body: init?.body });
    if (net.mode === "fail") return Promise.reject(new TypeError("Failed to fetch"));
    if (net.mode === "hold")
      return new Promise<Response>((_resolve, reject) => {
        net.held.push(() => reject(new TypeError("Failed to fetch")));
      });
    return Promise.resolve(
      new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
    );
  };
  const sendBeacon = (url: string, body?: unknown) => {
    net.sent.push({ url, body });
    return true;
  };
  class RecordingXhr {
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {}
    send(body?: unknown) {
      net.sent.push({ url: this.url, body });
    }
  }
  for (const realm of new Set<object>([win, globalThis])) {
    override(realm, "fetch", fetch);
    override(realm, "XMLHttpRequest", RecordingXhr);
  }
  for (const navigator of new Set<object>([win.navigator, globalThis.navigator]))
    override(navigator, "sendBeacon", sendBeacon);
  return net;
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

/** Every recorded request, address and body, as one readable text. */
async function readAll(sent: Sent[]): Promise<string> {
  const texts = await Promise.all(sent.map(async (s) => `${s.url}\n${await bodyText(s.body)}`));
  return texts.join("\n");
}

/** The events in the recorded ingestion requests, one per request or a batch, as PostHog reads them. */
async function capturedEvents(sent: Sent[]): Promise<Record<string, unknown>[]> {
  const events: Record<string, unknown>[] = [];
  for (const { url, body } of sent) {
    if (!url.startsWith(`${INGESTION}/e/`)) continue;
    const parsed: unknown = JSON.parse(await bodyText(body));
    const list: unknown[] = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.batch)
        ? parsed.batch
        : [parsed];
    for (const e of list) if (isRecord(e)) events.push(e);
  }
  return events;
}

function propertiesOf(events: Record<string, unknown>[], name: string): Record<string, unknown> {
  const props = events.find((e) => e.event === name)?.properties;
  if (!isRecord(props)) throw new Error(`no "${name}" event was sent`);
  return props;
}

const ingestion = (sent: Sent[]) => sent.filter((s) => s.url.startsWith(`${INGESTION}/e/`));

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits until `ready` or `ms` passed; the assertions after it say what was missing. */
async function until(ready: () => boolean | Promise<boolean>, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ready()) && Date.now() < end) await wait(50);
}

/** PostHog's retry poll runs every 3 s: a quiet period longer than that means nothing was due. */
const FLUSH_MS = 3600;

const storageKeys = (storage: Storage) => Object.keys(storage).filter((k) => k.includes("ph_"));

function clearCookies(): void {
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  }
}

/**
 * The console's wiring on a fresh page: the adapter loads the real SDK through the pinned-script
 * loader once consent allows it. `load` swaps in another loader (the landing's npm module).
 */
function setup(
  win: Window,
  integrity: string,
  page = PAGE,
  referrer = REFERRER,
  load?: () => Promise<PostHogWebClient>,
) {
  win.history.replaceState(null, "", page);
  Object.defineProperty(document, "referrer", { configurable: true, value: referrer });
  document.title = "Reem Haddad · Medical · Academorix";
  const net = recordNetwork(win);
  let loads = 0;
  const consent = createConsentStore();
  const analytics = createAnalytics({
    catalog: ACADEMORIX_EVENTS,
    adapters: [
      posthogWebAdapter({
        apiKey: TOKEN,
        apiHost: INGESTION,
        load:
          load ??
          posthogScriptLoader({
            src: SDK_SRC,
            integrity,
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
        externalScripts: !!load,
      }),
    ],
    consent,
  });
  return { net, consent, analytics, loads: () => loads };
}

let integrity = "";
const win = pageWindow();

beforeAll(async () => {
  integrity = await integrityOf(SDK);
});

beforeEach(() => {
  // Each test starts on a page that never ran PostHog.
  Reflect.deleteProperty(win, "posthog");
  localStorage.clear();
  sessionStorage.clear();
  clearCookies();
});

afterEach(() => {
  for (const revert of undo.splice(0)) revert();
});

describe("the real posthog-js build behind the adapter (ACA-2643)", () => {
  it("loads nothing before consent, sends no personal data, sends nothing after withdrawal", async () => {
    const { net, consent, analytics, loads } = setup(win, integrity);
    const sent = net.sent;

    // Unanswered, then refused: no code, no request, no storage.
    analytics.track("click", { target: "nav.home" });
    analytics.page("/athletes/ath_7Qk2/medical");
    analytics.identify("usr_reem", "staff");
    await wait(50);
    consent.dispatch({ type: "reject_all" });
    analytics.track("click", { target: "nav.home" });
    await wait(50);
    expect(loads()).toBe(0);
    expect(sent).toEqual([]);
    expect(Reflect.get(win, "posthog")).toBeUndefined();
    expect(Object.keys(localStorage)).toEqual([]);
    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(document.cookie).toBe("");

    // Allowed: the SDK runs once and only catalogued, scrubbed events go to the ingestion host,
    // each in its own request (no batching).
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    analytics.page("/athletes/ath_7Qk2/medical");
    await until(async () => (await capturedEvents(sent)).length >= 2);
    expect(loads()).toBe(1);
    expect(document.querySelectorAll("script")).toHaveLength(0);
    // Event ingestion only: no flags, no remote config, no further script.
    expect(sent.map((s) => s.url).filter((url) => !url.startsWith(`${INGESTION}/e/`))).toEqual([]);
    expect(ingestion(sent)).toHaveLength(2);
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
    expect(loads()).toBe(1);
    const afterRegrant = await readAll(sent);
    for (const value of PERSONAL) expect(afterRegrant).not.toContain(value);
  }, 30_000);
});

/*
 * On Vitest's fake clock. The SDK runs in the page's own script realm: its timers go through
 * jsdom to the faked Node timers, and its `Date.now` (which dates each retry) is pointed at the
 * fake clock too, so 35 s pass in a moment and every retry posthog-js would make falls due.
 */
describe("after a withdrawal not one request reaches PostHog, retries included (fake clock)", () => {
  const restore: (() => void)[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    const PageDate: unknown = Reflect.get(win, "Date");
    if (typeof PageDate === "function" && PageDate !== Date) {
      const original: unknown = Reflect.get(PageDate, "now");
      Reflect.set(PageDate, "now", () => Date.now());
      restore.push(() => Reflect.set(PageDate, "now", original));
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const revert of restore.splice(0)) revert();
    Reflect.deleteProperty(win.navigator, "onLine");
  });

  /** Sets what `navigator.onLine` answers; posthog-js's retry queue reads it at start. */
  function setOnline(online: boolean): void {
    Object.defineProperty(win.navigator, "onLine", { configurable: true, get: () => online });
  }

  const settle = () => vi.advanceTimersByTimeAsync(100);

  /** Everything after the withdrawal: the browser coming back online, 35 s, the page going away. */
  async function afterWithdrawal(): Promise<void> {
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    win.dispatchEvent(new Event("pagehide"));
    win.dispatchEvent(new Event("beforeunload"));
    win.dispatchEvent(new Event("unload"));
    await settle();
  }

  it("control: while consent stands, a failed send IS retried on this clock", async () => {
    const { net, consent, analytics } = setup(win, integrity, "/athletes");
    net.mode = "fail";
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    await settle();
    expect(ingestion(net.sent)).toHaveLength(1);
    net.mode = "ok";
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(ingestion(net.sent).map((s) => s.url)).toContainEqual(
      expect.stringContaining("retry_count=1"),
    );
    consent.dispatch({ type: "withdraw" });
  });

  it("V1: an event captured just before the withdrawal is not sent after it, unload included", async () => {
    const { net, consent, analytics } = setup(win, integrity, "/athletes?q=Reem+Haddad");
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    await settle();
    expect(ingestion(net.sent)).toHaveLength(1);
    const before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    await afterWithdrawal();
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);
  });

  it("V1b: no timer sends anything after the withdrawal, with no unload", async () => {
    const { net, consent, analytics } = setup(win, integrity, "/athletes");
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    await settle();
    const before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);
    expect(storageKeys(localStorage)).toEqual([`__ph_opt_in_out_${TOKEN}`]);
    expect(storageKeys(sessionStorage)).toEqual([]);
  });

  it("V3: a send that failed before the withdrawal is not retried after it", async () => {
    const { net, consent, analytics } = setup(win, integrity, "/athletes");
    net.mode = "fail";
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    await settle();
    expect(ingestion(net.sent)).toHaveLength(1);
    const before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    net.mode = "ok";
    await afterWithdrawal();
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);
  });

  it("offline first send: queued while offline, not sent when the browser comes back", async () => {
    setOnline(false);
    const { net, consent, analytics } = setup(win, integrity, "/athletes");
    net.mode = "fail";
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    analytics.page("/athletes");
    await settle();
    const before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    setOnline(true);
    net.mode = "ok";
    await afterWithdrawal();
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);
  });

  it("a send in flight at the withdrawal that fails after it is not retried", async () => {
    const { net, consent, analytics } = setup(win, integrity, "/athletes");
    net.mode = "hold";
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    await settle();
    expect(net.held).toHaveLength(1);
    const before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    net.mode = "ok";
    for (const fail of net.held.splice(0)) fail();
    await afterWithdrawal();
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);
  });

  it("session replay stays off: no recording is sent even when consent and the route allow it", async () => {
    const { net, consent, analytics } = setup(win, integrity, "/athletes");
    consent.dispatch({ type: "save", analytics: true, replay: true });
    analytics.page("/athletes");
    document.body.insertAdjacentHTML("beforeend", "<p>Reem Haddad</p>");
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(analytics.replaying).toBe(true);
    expect(net.sent.map((s) => s.url).filter((url) => !url.startsWith(`${INGESTION}/e/`))).toEqual(
      [],
    );
    vi.useRealTimers();
    const events = await capturedEvents(net.sent);
    expect(events.map((e) => e.event)).toEqual(["page_view"]);
    consent.dispatch({ type: "withdraw" });
  });

  it("V4: an invite code in the page and referrer reaches no request", async () => {
    const invite = `/i/${INVITE_CODE}?from=Reem`;
    const { net, consent, analytics } = setup(
      win,
      integrity,
      invite,
      `https://console.example.test${invite}#per_3Lm`,
    );
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.page(invite);
    analytics.track("click", { target: "nav.home" });
    await settle();
    vi.useRealTimers();
    const all = await readAll(net.sent);
    for (const value of [INVITE_CODE, "Reem", "per_3Lm"]) expect(all).not.toContain(value);
    const click = propertiesOf(await capturedEvents(net.sent), "click");
    expect(click).toMatchObject({
      $current_url: "http://localhost:3000/i/:id",
      $pathname: "/i/:id",
      $referrer: "https://console.example.test/i/:id",
      $session_entry_url: "http://localhost:3000/i/:id",
    });
    consent.dispatch({ type: "withdraw" });
  });

  it("V4: a record link's display id and QR token reach no request", async () => {
    const page = `/r/${DISPLAY_ID}?from=Reem`;
    const { net, consent, analytics } = setup(
      win,
      integrity,
      page,
      `https://console.example.test/r/${QR_TOKEN}#per_3Lm`,
    );
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.page(`/r/${DISPLAY_ID}`);
    analytics.track("click", { target: "nav.home" });
    await settle();
    vi.useRealTimers();
    const all = await readAll(net.sent);
    for (const value of [DISPLAY_ID, QR_TOKEN, "rqr_", "Reem", "per_3Lm"]) {
      expect(all).not.toContain(value);
    }
    const events = await capturedEvents(net.sent);
    const scrubbed = {
      $current_url: "http://localhost:3000/r/:id",
      $pathname: "/r/:id",
      $referrer: "https://console.example.test/r/:id",
      $session_entry_url: "http://localhost:3000/r/:id",
    };
    expect(propertiesOf(events, "click")).toMatchObject(scrubbed);
    expect(propertiesOf(events, "page_view")).toMatchObject({ ...scrubbed, path: "/r/:id" });
    consent.dispatch({ type: "withdraw" });
  });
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

  it("V4: /i/<code> becomes /i/:id inside every full-URL property", () => {
    const url = `https://console.academorix.com/i/${INVITE_CODE}?q=Reem#per_2`;
    const event = scrubPostHogUrls({
      uuid: "u",
      event: "click",
      properties: {
        $current_url: url,
        $session_entry_url: url,
        $referrer: url,
        $prev_pageview_url: url,
        $session_entry_referrer: url,
        $initial_current_url: url,
        $pathname: `/i/${INVITE_CODE}`,
        // Not named like an address, but holding one.
        $some_new_property: url,
        $set: { $current_url: url },
        $set_once: { $initial_person_info: { r: url, u: url }, $initial_referrer: "$direct" },
      },
      $set: { $current_url: url },
      $set_once: { $initial_person_info: { r: "$direct", u: url } },
    });
    const all = JSON.stringify(event);
    for (const value of [INVITE_CODE, "Reem", "per_2", "?"]) expect(all).not.toContain(value);
    const scrubbed = "https://console.academorix.com/i/:id";
    expect(event?.properties).toMatchObject({
      $current_url: scrubbed,
      $session_entry_url: scrubbed,
      $referrer: scrubbed,
      $prev_pageview_url: scrubbed,
      $session_entry_referrer: scrubbed,
      $initial_current_url: scrubbed,
      $pathname: "/i/:id",
      $some_new_property: scrubbed,
      $set: { $current_url: scrubbed },
      $set_once: {
        $initial_person_info: { r: scrubbed, u: scrubbed },
        $initial_referrer: "$direct",
      },
    });
    expect(event?.$set).toEqual({ $current_url: scrubbed });
    expect(event?.$set_once).toEqual({ $initial_person_info: { r: "$direct", u: scrubbed } });
  });

  it("normalizeUrl keeps scheme and host, drops user info, query and fragment", () => {
    expect(normalizeUrl(`https://reem:pw@console.example.test:8443/I/${INVITE_CODE}/x?q=1#f`)).toBe(
      "https://console.example.test:8443/I/:id/x",
    );
    expect(normalizeUrl("https://search.example/results?q=Reem")).toBe(
      "https://search.example/results",
    );
    expect(normalizeUrl(`/i/${INVITE_CODE}`)).toBe("/i/:id");
    expect(normalizeUrl("https://[not a url")).toBe(REDACTED);
  });
});

/*
 * The landing bundles posthog-js's npm module build instead (`loadPostHogModule`). It runs in the
 * test realm, on Vitest's faked timers and clock, and it minifies the retry queue's member name,
 * so this proves the adapter finds and closes it there too.
 */
describe("the npm module build the landing bundles (fake clock)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries while consent stands, none after a withdrawal, nothing personal sent", async () => {
    const invite = `/i/${INVITE_CODE}?from=Reem`;
    const { net, consent, analytics } = setup(
      win,
      integrity,
      invite,
      `https://site.example.test${invite}#per_3Lm`,
      loadPostHogModule,
    );
    // posthog-js reads `fetch` once, when its module runs: run it now, with the recorder in place.
    await loadPostHogModule();
    vi.useFakeTimers();
    const settle = () => vi.advanceTimersByTimeAsync(100);

    // Control: while consent stands, a failed send is retried on this clock.
    net.mode = "fail";
    consent.dispatch({ type: "save", analytics: true, replay: false });
    analytics.track("click", { target: "nav.home" });
    await settle();
    expect(ingestion(net.sent)).toHaveLength(1);
    net.mode = "ok";
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(ingestion(net.sent).map((s) => s.url)).toContainEqual(
      expect.stringContaining("retry_count=1"),
    );

    // A send that failed before the withdrawal is not retried after it.
    net.mode = "fail";
    analytics.track("click", { target: "nav.athletes" });
    await settle();
    let before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    net.mode = "ok";
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);

    // A send in flight at a second withdrawal that fails after it is not retried.
    consent.dispatch({ type: "save", analytics: true, replay: false });
    net.mode = "hold";
    analytics.track("click", { target: "nav.home" });
    await settle();
    expect(net.held).toHaveLength(1);
    before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    net.mode = "ok";
    for (const fail of net.held.splice(0)) fail();
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    win.dispatchEvent(new Event("pagehide"));
    win.dispatchEvent(new Event("unload"));
    await settle();
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);

    // Captured, then withdrawn in the same moment. This realm has CompressionStream, so with
    // compression posthog-js would call fetch only after the withdrawal; uncompressed, the event
    // has left by the time `track` returns, and nothing follows, not even after real time passes.
    win.dispatchEvent(new Event("pageshow"));
    consent.dispatch({ type: "save", analytics: true, replay: false });
    await settle();
    before = net.sent.length;
    analytics.track("click", { target: "nav.athletes" });
    expect(ingestion(net.sent.slice(before))).toHaveLength(1);
    before = net.sent.length;
    consent.dispatch({ type: "withdraw" });
    vi.useRealTimers();
    await wait(300);
    expect(net.sent.slice(before).map((s) => s.url)).toEqual([]);

    const all = await readAll(net.sent);
    for (const value of [INVITE_CODE, "Reem", "per_3Lm"]) expect(all).not.toContain(value);
    expect(propertiesOf(await capturedEvents(net.sent), "click")).toMatchObject({
      $current_url: "http://localhost:3000/i/:id",
      $referrer: "https://site.example.test/i/:id",
    });
  });
});
