import { afterEach, describe, expect, it, vi } from "vitest";

import { posthogWebAdapter, type PostHogWebClient } from "../adapters/posthog-web";
import { createConsentStore } from "../core/consent";
import { ACADEMORIX_EVENTS } from "../core/events";
import { createAnalytics } from "../core/tracker";
import { posthogScriptLoader, type PostHogScript } from "./posthog-script";

const SRC = "https://eu-assets.i.posthog.com/static/1.450.0/array.full.no-external.js";
const INTEGRITY = "sha384-7b+2SHNcWEs43+tvogoDBm00mEhBghh76cFa8pH0QH7PsWsG4O19vuI5EDUIXm7V";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function fakeClient() {
  return {
    init: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
  } satisfies PostHogWebClient;
}

/**
 * The console's wiring with the browser replaced: `appendScript` stands for the one network
 * request (the `<script>`), `finish` lets the download succeed or fail.
 */
function harness() {
  const client = fakeClient();
  const scripts: PostHogScript[] = [];
  const downloads: { resolve: () => void; reject: (e: Error) => void }[] = [];
  let ran = false;
  const appendScript = vi.fn(
    (script: PostHogScript) =>
      new Promise<void>((resolve, reject) => {
        scripts.push(script);
        downloads.push({ resolve, reject });
      }),
  );
  const consent = createConsentStore();
  const analytics = createAnalytics({
    catalog: ACADEMORIX_EVENTS,
    adapters: [
      posthogWebAdapter({
        apiKey: "phc_test",
        load: posthogScriptLoader({
          src: SRC,
          integrity: INTEGRITY,
          appendScript,
          readGlobal: () => (ran ? client : undefined),
        }),
        externalScripts: false,
      }),
    ],
    consent,
  });
  const finish = async (ok: boolean) => {
    const download = downloads.at(-1);
    if (!download) throw new Error("no download started");
    if (ok) {
      ran = true;
      download.resolve();
    } else download.reject(new Error("integrity"));
    await tick();
  };
  return { client, scripts, appendScript, consent, analytics, finish };
}

describe("posthog after consent (console, ACA-2643)", () => {
  it("loads no code and makes no request before consent, unset or refused", async () => {
    const h = harness();
    h.analytics.track("click", { target: "nav.home" });
    h.analytics.page("/athletes");
    h.analytics.identify("usr_reem", "staff");
    h.analytics.page("/athletes");
    await tick();
    h.consent.dispatch({ type: "reject_all" });
    h.analytics.track("click", { target: "nav.athletes" });
    await tick();
    expect(h.appendScript).not.toHaveBeenCalled();
    expect(h.client.init).not.toHaveBeenCalled();
    expect(h.client.capture).not.toHaveBeenCalled();
  });

  it("after consent: one pinned, integrity-checked script, then the catalogued events", async () => {
    const h = harness();
    h.consent.dispatch({ type: "save", analytics: true, replay: false });
    h.analytics.track("click", { target: "nav.home" });
    h.analytics.track("click", { target: "nav.athletes" });
    await tick();
    expect(h.scripts).toEqual([{ src: SRC, integrity: INTEGRITY }]);
    expect(h.client.init).not.toHaveBeenCalled();
    await h.finish(true);
    expect(h.client.init).toHaveBeenCalledTimes(1);
    const [token, config] = h.client.init.mock.calls[0] ?? [];
    expect(token).toBe("phc_test");
    expect(config).toMatchObject({
      api_host: "https://eu.i.posthog.com",
      autocapture: false,
      capture_pageview: false,
      disable_session_recording: true,
      disable_external_dependency_loading: true,
      opt_out_persistence_by_default: true,
      advanced_disable_flags: true,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_surveys: true,
      session_recording: { maskAllInputs: true, maskTextSelector: "*" },
    });
    const targets = h.client.capture.mock.calls.map((call) => call[1]?.target);
    expect(targets).toEqual(["nav.home", "nav.athletes"]);
    expect(h.appendScript).toHaveBeenCalledTimes(1);
  });

  it("withdrawal stops recording and sending and clears PostHog's storage", async () => {
    const h = harness();
    h.consent.dispatch({ type: "accept_all" });
    h.analytics.track("click", { target: "nav.home" });
    await h.finish(true);
    h.client.capture.mockClear();
    h.client.startSessionRecording.mockClear();
    h.consent.dispatch({ type: "withdraw" });
    expect(h.client.stopSessionRecording).toHaveBeenCalled();
    expect(h.client.reset).toHaveBeenCalled();
    expect(h.client.opt_out_capturing).toHaveBeenCalled();
    h.analytics.track("click", { target: "nav.athletes" });
    h.analytics.page("/athletes");
    await tick();
    expect(h.client.capture).not.toHaveBeenCalled();
    expect(h.client.startSessionRecording).not.toHaveBeenCalled();
    expect(h.appendScript).toHaveBeenCalledTimes(1);
  });

  it("withdrawal while the SDK downloads: it is never initialised; a new yes starts it", async () => {
    const h = harness();
    h.consent.dispatch({ type: "save", analytics: true, replay: false });
    h.analytics.track("click", { target: "nav.home" });
    await tick();
    h.consent.dispatch({ type: "withdraw" });
    await h.finish(true);
    expect(h.client.init).not.toHaveBeenCalled();
    expect(h.client.capture).not.toHaveBeenCalled();
    h.consent.dispatch({ type: "save", analytics: true, replay: false });
    h.analytics.track("click", { target: "nav.athletes" });
    await tick();
    expect(h.client.init).toHaveBeenCalledTimes(1);
    expect(h.client.capture.mock.calls.map((call) => call[1]?.target)).toEqual(["nav.athletes"]);
    expect(h.appendScript).toHaveBeenCalledTimes(1);
  });

  it("a failed download (blocked, offline, integrity) leaves PostHog off with no retries", async () => {
    const h = harness();
    h.consent.dispatch({ type: "accept_all" });
    h.analytics.track("click", { target: "nav.home" });
    await h.finish(false);
    h.analytics.track("click", { target: "nav.athletes" });
    await tick();
    expect(h.appendScript).toHaveBeenCalledTimes(1);
    expect(h.client.init).not.toHaveBeenCalled();
  });

  it("refuses an address that is not https and a missing or malformed hash", async () => {
    const appendScript = vi.fn(async () => {});
    const cases: PostHogScript[] = [
      { src: SRC, integrity: "" },
      { src: SRC, integrity: "md5-abc" },
      { src: SRC, integrity: "sha384-not base64!" },
      {
        src: "http://eu-assets.i.posthog.com/static/1.450.0/array.full.no-external.js",
        integrity: INTEGRITY,
      },
      { src: "not a url", integrity: INTEGRITY },
    ];
    for (const c of cases)
      await expect(posthogScriptLoader({ ...c, appendScript })()).rejects.toThrow(/posthog/);
    expect(appendScript).not.toHaveBeenCalled();
  });

  it("a script that runs but leaves no client is a failure, not a crash", async () => {
    const load = posthogScriptLoader({
      src: SRC,
      integrity: INTEGRITY,
      appendScript: async () => {},
      readGlobal: () => ({ init: "nope" }),
    });
    await expect(load()).rejects.toThrow(/left no client/);
  });
});

describe("the default script tag", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("carries the integrity hash, no credentials and no Referer", async () => {
    const listeners = new Map<string, () => void>();
    const tag = {
      src: "",
      integrity: "",
      crossOrigin: "",
      referrerPolicy: "",
      async: false,
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      remove: vi.fn(),
    };
    const appended: unknown[] = [];
    vi.stubGlobal("document", {
      createElement: (name: string) => (name === "script" ? tag : null),
      head: { append: (node: unknown) => appended.push(node) },
    });
    const client = fakeClient();
    vi.stubGlobal("window", { posthog: client });
    const loading = posthogScriptLoader({ src: SRC, integrity: INTEGRITY })();
    await tick();
    expect(appended).toEqual([tag]);
    expect(tag).toMatchObject({
      src: SRC,
      integrity: INTEGRITY,
      crossOrigin: "anonymous",
      referrerPolicy: "no-referrer",
      async: true,
    });
    listeners.get("load")?.();
    await expect(loading).resolves.toBe(client);
  });

  it("removes the tag and rejects when the browser refuses it", async () => {
    const listeners = new Map<string, () => void>();
    const tag = {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      remove: vi.fn(),
    };
    vi.stubGlobal("document", { createElement: () => tag, head: { append: () => {} } });
    const loading = posthogScriptLoader({ src: SRC, integrity: INTEGRITY })();
    await tick();
    listeners.get("error")?.();
    await expect(loading).rejects.toThrow(/did not load/);
    expect(tag.remove).toHaveBeenCalled();
  });
});
