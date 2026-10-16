import { describe, expect, it } from "vitest";

import { createConsentStore, memoryConsentStorage } from "../core/consent";
import { ACADEMORIX_EVENTS } from "../core/events";
import { REDACTED, scrubUtm } from "../core/redact";
import { createAnalytics, type TrackedEvent } from "../core/tracker";
import { bindAttributionConsent, CLICK_ID_KEYS, createAttributionStore } from "./attribution";

const DAY = 86_400_000;
const LAUNCH =
  "?utm_source=instagram&utm_medium=reel&utm_campaign=launch-2026-11&utm_content=f03-ar&fbclid=AbC123&other=x";

function store(t = { now: 0 }) {
  return createAttributionStore({ storage: memoryConsentStorage(), now: () => t.now });
}

describe("first-touch attribution", () => {
  it("keeps the first visit's campaign codes only, and ignores other params and click ids", () => {
    const s = store();
    expect(s.capture(LAUNCH)).toEqual({
      utm_source: "instagram",
      utm_medium: "reel",
      utm_campaign: "launch-2026-11",
      utm_content: "f03-ar",
    });
    s.capture("?utm_source=tiktok&utm_medium=cpc");
    expect(s.get().utm_source).toBe("instagram");
  });

  it("stores nothing for a visit without campaign params", () => {
    const s = store();
    expect(s.capture("?ref=home")).toEqual({});
    s.capture("?utm_source=linkedin");
    expect(s.get()).toEqual({ utm_source: "linkedin" });
  });

  it("expires after the TTL, then a new first touch wins", () => {
    const t = { now: 0 };
    const s = store(t);
    s.capture("?utm_source=instagram");
    t.now = 91 * DAY;
    expect(s.get()).toEqual({});
    s.capture("?utm_source=tiktok");
    expect(s.get()).toEqual({ utm_source: "tiktok" });
  });

  it("clear() forgets the record (consent rejected)", () => {
    const s = store();
    s.capture(LAUNCH);
    s.clear();
    expect(s.get()).toEqual({});
  });

  it("decorates a console link without overriding its own params", () => {
    const s = store();
    s.capture(LAUNCH);
    const href = new URL(
      s.decorate("https://console.academorix.com/sign-up?plan=pro&utm_source=pricing"),
    );
    expect(href.searchParams.get("plan")).toBe("pro");
    expect(href.searchParams.get("utm_source")).toBe("pricing");
    expect(href.searchParams.get("utm_campaign")).toBe("launch-2026-11");
    expect(href.searchParams.get("fbclid")).toBeNull();
    expect(s.decorate("/relative")).toBe("/relative");
  });

  it("utm() returns the utm codes only (no click ids)", () => {
    const s = store();
    s.capture(LAUNCH);
    expect(s.utm()).toEqual({
      utm_source: "instagram",
      utm_medium: "reel",
      utm_campaign: "launch-2026-11",
      utm_content: "f03-ar",
    });
  });

  it("survives corrupt or blocked storage", () => {
    const s = createAttributionStore({
      storage: {
        get: () => "{not json",
        set: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(s.get()).toEqual({});
    expect(s.capture("?utm_source=x")).toEqual({ utm_source: "x" });
  });
});

describe("attribution follows consent", () => {
  function bound() {
    const consent = createConsentStore();
    const utm = store();
    const clickIds = createAttributionStore({
      storage: memoryConsentStorage(),
      keys: CLICK_ID_KEYS,
    });
    const unbind = bindAttributionConsent(consent, { utm, clickIds }, LAUNCH);
    return { consent, utm, clickIds, unbind };
  }

  it("utm codes are captured at once; click ids wait for marketing", () => {
    const { consent, utm, clickIds } = bound();
    expect(utm.get().utm_source).toBe("instagram");
    expect(clickIds.get()).toEqual({});
    consent.dispatch({ type: "save", analytics: true, replay: false });
    expect(clickIds.get()).toEqual({}); // analytics alone never keeps a click id
    consent.dispatch({ type: "save", analytics: false, replay: false, marketing: true });
    expect(clickIds.get()).toEqual({ fbclid: "AbC123" });
    expect(clickIds.decorate("https://console.academorix.com/sign-up")).toContain("fbclid=AbC123");
  });

  it("withdrawing marketing forgets click ids; refusing analytics forgets utm codes", () => {
    const { consent, utm, clickIds } = bound();
    consent.dispatch({ type: "accept_all" });
    expect(clickIds.get().fbclid).toBe("AbC123");
    consent.dispatch({ type: "save", analytics: true, replay: false, marketing: false });
    expect(clickIds.get()).toEqual({});
    expect(utm.get().utm_source).toBe("instagram");
    consent.dispatch({ type: "reject_all" });
    expect(utm.get()).toEqual({});
  });

  it("unbinding stops following consent", () => {
    const { consent, clickIds, unbind } = bound();
    unbind();
    consent.dispatch({ type: "accept_all" });
    expect(clickIds.get()).toEqual({});
  });
});

describe("campaign codes in events", () => {
  it("scrubUtm keeps codes, redacts emails, free text and phone numbers", () => {
    expect(scrubUtm(" Launch-2026-11 ")).toBe("launch-2026-11");
    expect(scrubUtm("f12-en")).toBe("f12-en");
    expect(scrubUtm("me@example.com")).toBe(REDACTED);
    expect(scrubUtm("hello world")).toBe(REDACTED);
    expect(scrubUtm("973-3612-3456")).toBe(REDACTED);
  });

  it("trial_started carries plan, trial days, locale and utm codes — nothing else", () => {
    const events: TrackedEvent[] = [];
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [{ id: "rec", category: "local", track: (e) => events.push(e) }],
      consent: createConsentStore(),
    });
    const s = store();
    s.capture(`${LAUNCH}&utm_term=jane@x.com`);
    a.track("trial_started", { plan: "pro", trial_days: 15, locale: "ar", ...s.utm() });
    expect(events[0]?.props).toEqual({
      plan: "pro",
      trial_days: 15,
      locale: "ar",
      utm_source: "instagram",
      utm_medium: "reel",
      utm_campaign: "launch-2026-11",
      utm_content: "f03-ar",
      utm_term: REDACTED,
    });
  });
});
