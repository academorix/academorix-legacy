import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { debugAdapter } from "../adapters/debug";
import { ga4Adapter } from "../adapters/ga4";
import { googleAdsAdapter } from "../adapters/google-ads";
import { linkedInInsightAdapter } from "../adapters/linkedin-insight";
import { metaPixelAdapter } from "../adapters/meta-pixel";
import { posthogNativeAdapter, type PostHogNativeLike } from "../adapters/posthog-native";
import { posthogWebAdapter, scrubPostHogUrls } from "../adapters/posthog-web";
import { snapPixelAdapter } from "../adapters/snap-pixel";
import { tiktokPixelAdapter } from "../adapters/tiktok-pixel";
import { AnalyticsProvider } from "../react/context";
import { Trackable } from "../web/trackable";
import { CatalogError, defineEvents, p } from "../catalog";
import {
  allows,
  consentReducer,
  createConsentStore,
  initialConsent,
  memoryConsentStorage,
  readStoredConsent,
} from "../consent";
import { ACADEMORIX_EVENTS, MARKETING_CHANNEL_SETS, marketingChannelSet } from "../events";
import { normalizePath, normalizeUrl, REDACTED, sanitizeProps, scrubLabel } from "../redact";
import { replayAllowedOn } from "../replay";
import { createAnalytics, type AnalyticsAdapter, type TrackedEvent } from "../tracker";

const NOW = new Date("2026-09-28T12:00:00.000Z");

function recorder(category: "local" | "analytics" = "analytics") {
  const events: TrackedEvent[] = [];
  const replay: boolean[] = [];
  const adapter: AnalyticsAdapter = {
    id: `rec-${category}`,
    category,
    track: (e) => events.push(e),
    setReplay: (on) => replay.push(on),
  };
  return { adapter, events, replay };
}

function setup(consentRaw: string | null = null) {
  const provider = recorder("analytics");
  const local = recorder("local");
  const consent = createConsentStore({ storage: memoryConsentStorage(consentRaw), now: () => NOW });
  const analytics = createAnalytics({
    catalog: ACADEMORIX_EVENTS,
    adapters: [local.adapter, provider.adapter],
    consent,
    context: { surface: "console" },
    now: () => NOW,
  });
  return { analytics, consent, provider, local };
}

describe("no child PII — catalog", () => {
  it("refuses a property whose name looks like personal data", () => {
    for (const key of [
      "athlete_name",
      "child_dob",
      "email",
      "guardian_phone",
      "medical_note",
      "first_name",
      "photo_url",
      "allergies",
    ]) {
      expect(() => defineEvents({ bad_event: { [key]: p.label() } })).toThrow(CatalogError);
    }
    expect(() => defineEvents({ BadName: {} })).toThrow(CatalogError);
  });

  it("the standard catalog passes its own check", () => {
    expect(() => defineEvents(ACADEMORIX_EVENTS)).not.toThrow();
  });

  it("a marketing channel list is one closed enum value, in canonical order", () => {
    expect(marketingChannelSet(["sms", "email"])).toBe("email,sms");
    expect(marketingChannelSet(["in_app", "push", "email", "sms"])).toBe("email,push,in_app,sms");
    expect(marketingChannelSet([])).toBeNull();
    expect(marketingChannelSet(["whatsapp"])).toBeNull();
    expect(new Set(MARKETING_CHANNEL_SETS).size).toBe(15);
  });
});

describe("no child PII — redaction", () => {
  it("drops undeclared keys and ill-typed values", () => {
    const r = sanitizeProps(ACADEMORIX_EVENTS.rsvp_answered, {
      event_id: "evt_42",
      response: "going",
      event_kind: "training",
      persona: "family",
      athlete_name: "Adam Haddad",
      dob: "2016-04-02",
      guardian_email: "reem@example.com",
    });
    expect(r.props).toEqual({
      event_id: "evt_42",
      response: "going",
      event_kind: "training",
      persona: "family",
    });
    expect(r.dropped.sort()).toEqual(["athlete_name", "dob", "guardian_email"]);
    expect(
      sanitizeProps(ACADEMORIX_EVENTS.rsvp_answered, { response: "yes please" }).props,
    ).toEqual({});
  });

  it("staff mode events keep enums and counts only (spec 054 Req 11)", () => {
    const task = sanitizeProps(ACADEMORIX_EVENTS.staff_task_completed, {
      task: "pickup_verified",
      profile: "desk",
      offline: true,
      duration_ms: 4200,
      athlete_id: "ath_adam",
      guardian_name: "Sara",
    });
    expect(task.props).toEqual({
      task: "pickup_verified",
      profile: "desk",
      offline: true,
      duration_ms: 4200,
    });
    expect(task.dropped.sort()).toEqual(["athlete_id", "guardian_name"]);
    expect(
      sanitizeProps(ACADEMORIX_EVENTS.staff_task_completed, { task: "released Adam" }).props,
    ).toEqual({});

    const handoff = sanitizeProps(ACADEMORIX_EVENTS.staff_console_handoff, {
      target_kind: "invoice",
      from: "/staff/athletes/ath_adam?invoice=inv_77",
    });
    expect(handoff.props).toEqual({ target_kind: "invoice", from: "/staff/athletes/:id" });

    expect(
      sanitizeProps(ACADEMORIX_EVENTS.desk_queue_replayed, { sent: 3, conflicts: 1, ids: "x" })
        .props,
    ).toEqual({ sent: 3, conflicts: 1 });
  });

  it("domain events (row 20.16): a public invoice id, a sport key and an amount; never who", () => {
    const paid = sanitizeProps(ACADEMORIX_EVENTS.invoice_paid, {
      invoice_id: "inv_2026_001",
      currency: "AED",
      amount_minor: 45000,
      method: "bank_transfer",
      payer_name: "Reem",
      athlete_id: "ath_adam",
    });
    expect(paid.props).toEqual({
      invoice_id: "inv_2026_001",
      currency: "AED",
      amount_minor: 45000,
      method: "bank_transfer",
    });
    expect(paid.dropped.sort()).toEqual(["athlete_id", "payer_name"]);
    // A person id smuggled into the invoice id is redacted, not sent.
    expect(sanitizeProps(ACADEMORIX_EVENTS.invoice_paid, { invoice_id: "per_9" }).props).toEqual({
      invoice_id: REDACTED,
    });

    const reg = sanitizeProps(ACADEMORIX_EVENTS.athlete_registered, {
      sport: "football",
      source: "import",
      first_name: "Adam",
    });
    expect(reg.props).toEqual({ sport: "football", source: "import" });
    expect(
      sanitizeProps(ACADEMORIX_EVENTS.athlete_registered, { sport: "ath_adam" }).props.sport,
    ).toBe(REDACTED);
  });

  it("never lets a person id through, even into an id property", () => {
    const spec = { thing: p.id() };
    expect(sanitizeProps(spec, { thing: "ath_adam" }).props.thing).toBe(REDACTED);
    expect(sanitizeProps(spec, { thing: "per_123" }).props.thing).toBe(REDACTED);
    expect(sanitizeProps(spec, { thing: "not an id" }).props.thing).toBe(REDACTED);
    expect(sanitizeProps(spec, { thing: "inv_2026_001" }).props.thing).toBe("inv_2026_001");
  });

  it("scrubs labels that carry an email, a phone, a date or a person id", () => {
    expect(scrubLabel("cta.book_demo")).toBe("cta.book_demo");
    expect(scrubLabel("reem@example.com")).toBe(REDACTED);
    expect(scrubLabel("Call +973 3312 3456")).toBe(REDACTED);
    expect(scrubLabel("born 2016-04-02")).toBe(REDACTED);
    expect(scrubLabel("ath_adam")).toBe(REDACTED);
    expect(scrubLabel("x".repeat(200))).toHaveLength(80);
  });

  it("normalises paths: ids, numbers and emails become :id; query and hash are dropped", () => {
    expect(normalizePath("/players/ath_adam?tab=medical#top")).toBe("/players/:id");
    expect(normalizePath("/invoices/inv_77/pay")).toBe("/invoices/:id/pay");
    expect(normalizePath("/u/reem%40example.com")).toBe("/u/:id");
    expect(normalizePath("/teams/12345")).toBe("/teams/:id");
    expect(normalizePath("")).toBe("/");
  });

  it("ACA-2144: an invite link's code and an invite token never survive a path", () => {
    expect(normalizePath("/i/K7QM-4XPA")).toBe("/i/:id");
    expect(normalizePath("/I/k7qm4xpa/")).toBe("/I/:id/");
    expect(normalizePath("/invite/accept?token=ten_fakefakefakefakefakefakefa.fake-123")).toBe(
      "/invite/accept",
    );
    expect(normalizePath("/sign-in?next=%2Finvite%2Faccept%3Ftoken%3Dten_x.y")).toBe("/sign-in");
    // Not an invite link: a page called "i" elsewhere keeps its words.
    expect(normalizePath("/help/i/faq")).toBe("/help/i/faq");
  });

  it("ACA-2643: the path is decoded and its slashes collapsed before the scrub", () => {
    // A doubled slash or an escaped one still reads as the invite route.
    expect(normalizePath("//i/K7QM-4XPA")).toBe("/i/:id");
    expect(normalizePath("/i%2FK7QM-4XPA")).toBe("/i/:id");
    expect(normalizePath("/I%2fk7qm4xpa/")).toBe("/I/:id/");
    expect(normalizePath("///r//GRD-000045")).toBe("/r/:id");
    // An escaped `?` or `#` ends the path once decoded.
    expect(normalizePath("/athletes%3Fq%3DReem")).toBe("/athletes");
    expect(normalizePath("/athletes%23per_3Lm")).toBe("/athletes");
    // A malformed escape cannot be read, so nothing of the path is kept.
    expect(normalizePath("/i/K7QM%zz")).toBe(REDACTED);
    expect(normalizePath("/athletes/%E0%A4%A")).toBe(REDACTED);
    expect(normalizeUrl("https://console.example.test/r/ATH-000123%zz?q=1")).toBe(REDACTED);
  });

  it("ACA-2643: a record link's reference never survives, nor a display id or a signed id", () => {
    // `/r/<ref>`: a display id or a QR token, and whatever else follows `/r/`.
    expect(normalizePath("/r/ATH-000123")).toBe("/r/:id");
    expect(normalizePath("/r/rqr_7Qk2mPz.Hc3u_9-xYzAbCdEfGhIjKlMnOpQrStUvWxYz0123456789a")).toBe(
      "/r/:id",
    );
    expect(normalizePath("/R/anything-at-all")).toBe("/R/:id");
    expect(normalizeUrl("https://console.academorix.com/r/GRD-000045?from=qr#per_1")).toBe(
      "https://console.academorix.com/r/:id",
    );
    // Display ids and signed ids anywhere in a path.
    expect(normalizePath("/athletes/ATH-000123/medical")).toBe("/athletes/:id/medical");
    expect(normalizePath("/guardians/grd-45")).toBe("/guardians/:id");
    expect(normalizePath("/qr/rqr_x.mac")).toBe("/qr/:id");
    // Not a record link: a page called "r" elsewhere keeps its words.
    expect(normalizePath("/reports/r/summary")).toBe("/reports/r/summary");
  });

  it("ACA-2643: an ordinary path comes through unchanged", () => {
    expect(normalizePath("/athletes")).toBe("/athletes");
    expect(normalizePath("/settings/billing/plan")).toBe("/settings/billing/plan");
    expect(normalizePath("/reports/term-review")).toBe("/reports/term-review");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/help/i/faq/")).toBe("/help/i/faq/");
    expect(normalizeUrl("https://console.academorix.com/schedule/week")).toBe(
      "https://console.academorix.com/schedule/week",
    );
  });

  it("end to end: what reaches a provider has no PII", () => {
    const { analytics, consent, provider } = setup();
    consent.dispatch({ type: "accept_all" });
    analytics.track("click", {
      target: "family.child_card",
      href: "/players/ath_adam",
      // Not in the catalog: dropped even though the caller passed it.
      ...({ child_name: "Adam", email: "reem@example.com" } as object),
    } as never);
    expect(provider.events).toHaveLength(1);
    const sent = JSON.stringify(provider.events[0]);
    expect(sent).not.toMatch(/Adam|adam|reem|@/);
    expect(provider.events[0]!.props).toEqual({
      target: "family.child_card",
      href: "/players/:id",
    });
    expect(provider.events[0]!.context).toEqual({ surface: "console" });
  });

  it("athlete personas (children) are never identified", () => {
    const identify = vi.fn();
    const consent = createConsentStore();
    consent.dispatch({ type: "accept_all" });
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [{ id: "x", category: "analytics", track: () => undefined, identify }],
      consent,
    });
    a.identify("usr_kid", "athlete");
    expect(identify).not.toHaveBeenCalled();
    a.identify("usr_reem", "family");
    expect(identify).toHaveBeenCalledWith("usr_reem");
  });
});

describe("children and consent gate", () => {
  it("with consent unset, track reaches no provider adapter but reaches the debug adapter", () => {
    const provider = recorder("analytics");
    const local = recorder("local");
    const consent = createConsentStore(); // unset
    const analytics = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [provider.adapter, local.adapter],
      consent,
    });
    analytics.track("click", { target: "nav.athletes" });
    expect(provider.events).toHaveLength(0);
    expect(local.events).toHaveLength(1);
    expect(local.events[0]!.name).toBe("click");
  });

  it("after withdraw, identify is not forwarded and later events stop", () => {
    const identify = vi.fn();
    const track = vi.fn();
    const consent = createConsentStore();
    consent.dispatch({ type: "accept_all" });
    const analytics = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [{ id: "x", category: "analytics", track, identify }],
      consent,
    });
    // Before withdraw: identify works for non-athlete personas
    analytics.identify("usr_reem", "family");
    expect(identify).toHaveBeenCalledTimes(1);
    analytics.track("click", { target: "nav.home" });
    expect(track).toHaveBeenCalledTimes(1);
    // Withdraw
    consent.dispatch({ type: "withdraw" });
    // After withdraw: identify and track are no longer forwarded
    analytics.identify("usr_other", "coach");
    analytics.track("click", { target: "nav.teams" });
    expect(identify).toHaveBeenCalledTimes(1); // no new call
    expect(track).toHaveBeenCalledTimes(1); // no new call
  });

  it("identify with an athlete persona never reaches an adapter even with accept_all", () => {
    const identify = vi.fn();
    const consent = createConsentStore();
    consent.dispatch({ type: "accept_all" });
    const analytics = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [{ id: "x", category: "analytics", track: () => undefined, identify }],
      consent,
    });
    // Adult personas should forward to adapters
    analytics.identify("usr_guardian", "family");
    expect(identify).toHaveBeenCalledWith("usr_guardian");
    // Athlete (child) persona is never identified
    identify.mockClear();
    analytics.identify("usr_minor", "athlete");
    expect(identify).not.toHaveBeenCalled();
    // Re-test with another child-like value if the type allows
    identify.mockClear();
    analytics.identify("usr_other_minor", "athlete");
    expect(identify).not.toHaveBeenCalled();
  });

  it("events tracked for an athlete persona carry no userId/distinctId in what the adapter receives", () => {
    const provider = recorder("analytics");
    const consent = createConsentStore();
    consent.dispatch({ type: "accept_all" });
    const analytics = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [provider.adapter],
      consent,
    });
    // Identify an athlete — should be no-op
    analytics.identify("usr_minor", "athlete");
    // Track an event
    analytics.track("click", { target: "profile.view" });
    expect(provider.events).toHaveLength(1);
    const event = provider.events[0]!;
    expect(event.name).toBe("click");
    expect(event).not.toHaveProperty("userId");
    expect(event).not.toHaveProperty("distinctId");
    expect(event.props).not.toHaveProperty("userId");
    expect(event.props).not.toHaveProperty("distinctId");
  });
});

describe("consent state machine", () => {
  it("starts unset: only necessary is allowed", () => {
    const s = initialConsent();
    expect(allows(s, "necessary")).toBe(true);
    expect(allows(s, "analytics")).toBe(false);
    expect(allows(s, "replay")).toBe(false);
  });

  it("accept / reject / save / withdraw / reset", () => {
    let s = consentReducer(initialConsent(), { type: "accept_all" }, NOW);
    expect(s).toMatchObject({
      status: "set",
      choices: { analytics: true, replay: true },
      updatedAt: NOW.toISOString(),
    });
    s = consentReducer(s, { type: "withdraw" }, NOW);
    expect(s.choices).toEqual({
      necessary: true,
      analytics: false,
      replay: false,
      advertising: false,
    });
    expect(s.status).toBe("set");
    s = consentReducer(s, { type: "save", analytics: false, replay: true }, NOW);
    expect(s.choices.replay).toBe(false); // replay needs analytics
    s = consentReducer(s, { type: "save", analytics: true, replay: false }, NOW);
    expect(allows(s, "analytics")).toBe(true);
    expect(allows(s, "replay")).toBe(false);
    s = consentReducer(s, { type: "reset" }, NOW);
    expect(s.status).toBe("unset");
    expect(consentReducer(s, { type: "reject_all" }, NOW).choices.analytics).toBe(false);
  });

  it("persists, and a new policy version asks again", () => {
    const storage = memoryConsentStorage();
    createConsentStore({ storage, policyVersion: 2 }).dispatch({ type: "accept_all" });
    expect(createConsentStore({ storage, policyVersion: 2 }).get().choices.analytics).toBe(true);
    expect(createConsentStore({ storage, policyVersion: 3 }).get().status).toBe("unset");
    expect(readStoredConsent("{not json", 1).status).toBe("unset");
    expect(
      readStoredConsent(
        JSON.stringify({
          status: "set",
          policyVersion: 1,
          choices: { analytics: false, replay: true },
        }),
        1,
      ).choices.replay,
    ).toBe(false);
  });

  it("storage that throws doesn't break consent", () => {
    const store = createConsentStore({
      storage: {
        get: () => {
          throw new Error("blocked");
        },
        set: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(store.dispatch({ type: "accept_all" }).choices.analytics).toBe(true);
  });
});

describe("consent gating", () => {
  it("providers get nothing before consent; the local debug adapter always does", () => {
    const { analytics, provider, local } = setup();
    analytics.track("click", { target: "nav.athletes" });
    expect(provider.events).toHaveLength(0);
    expect(local.events).toHaveLength(1);
  });

  it("after accept, providers receive; after withdraw, they stop", () => {
    const { analytics, consent, provider } = setup();
    consent.dispatch({ type: "accept_all" });
    analytics.track("click", { target: "nav.athletes" });
    consent.dispatch({ type: "withdraw" });
    analytics.track("click", { target: "nav.teams" });
    expect(provider.events.map((e) => e.props.target)).toEqual(["nav.athletes"]);
  });

  it("'necessary only' sends nothing to providers", () => {
    const { analytics, consent, provider } = setup();
    consent.dispatch({ type: "reject_all" });
    analytics.page("/athletes");
    analytics.track("form_step_completed", {
      form_id: "m1.branch",
      step_id: "details",
      step_index: 0,
    });
    expect(provider.events).toHaveLength(0);
  });

  it("unknown events are refused", () => {
    const onUnknownEvent = vi.fn();
    const consent = createConsentStore();
    const local = recorder("local");
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [local.adapter],
      consent,
      onUnknownEvent,
    });
    a.track("not_an_event" as never, {} as never);
    expect(onUnknownEvent).toHaveBeenCalledWith("not_an_event");
    expect(local.events).toHaveLength(0);
  });
});

describe("masked replay gating", () => {
  it("blocks medical and safeguarding routes", () => {
    for (const path of [
      "/safety/medical/ath_1",
      "/safety/medical-edit",
      "/cases/sgc_1",
      "/safety/concern",
      "/safety/incident/inc_1",
      "/safety/report-incident",
      "/safeguarding",
      "/medical",
      // The academy community: moderation (report notes), oversight and the feed (review L3).
      "/community/moderation",
      "/community/report",
      "/community/decide",
      "/community",
      "/communication/community",
      // Messages: threads with minors and guardians.
      "/communication/messages",
      "/messages",
    ]) {
      expect(replayAllowedOn(path)).toBe(false);
    }
    for (const path of ["/", "/athletes", "/schedule", "/safety", "/safety/pickup/ath_1"]) {
      expect(replayAllowedOn(path)).toBe(true);
    }
  });

  it("replay runs only with replay consent AND an allowed route", () => {
    const { analytics, consent, provider } = setup();
    analytics.page("/athletes");
    expect(analytics.replaying).toBe(false);
    consent.dispatch({ type: "save", analytics: true, replay: false });
    expect(analytics.replaying).toBe(false);
    consent.dispatch({ type: "accept_all" });
    expect(analytics.replaying).toBe(true);
    analytics.page("/safety/medical/ath_1");
    expect(analytics.replaying).toBe(false);
    analytics.page("/schedule");
    expect(analytics.replaying).toBe(true);
    consent.dispatch({ type: "withdraw" });
    expect(analytics.replaying).toBe(false);
    expect(provider.replay).toEqual([true, false, true, false]);
  });

  it("a support session (spec 046, 8.3) stops replay and tags every event", () => {
    const { analytics, consent, provider } = setup();
    consent.dispatch({ type: "accept_all" });
    analytics.page("/athletes");
    expect(analytics.replaying).toBe(true);
    analytics.setImpersonated(true);
    expect(analytics.replaying).toBe(false);
    analytics.page("/schedule");
    expect(analytics.replaying).toBe(false);
    expect(provider.events.at(-1)?.context).toMatchObject({ impersonated: "true" });
    analytics.setImpersonated(false);
    expect(analytics.replaying).toBe(true);
    analytics.track("help_opened", { route: "/schedule", category: "panel" });
    expect(provider.events.at(-1)?.context).not.toHaveProperty("impersonated");
  });
});

describe("adapters", () => {
  it("debug adapter records locally and flags dropped props", () => {
    const log = vi.fn();
    const debug = debugAdapter({ log });
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [debug],
      consent: createConsentStore(),
    });
    a.track("click", { target: "x", ...({ email: "a@b.co" } as object) } as never);
    expect(debug.events).toHaveLength(1);
    expect(log).toHaveBeenCalledWith("[analytics] click: dropped undeclared/invalid props", [
      "email",
    ]);
  });

  it("posthog web: not loaded before consent; masked config; opt out on withdraw", async () => {
    const ph = {
      init: vi.fn(),
      capture: vi.fn(),
      identify: vi.fn(),
      reset: vi.fn(),
      opt_in_capturing: vi.fn(),
      opt_out_capturing: vi.fn(),
      startSessionRecording: vi.fn(),
      stopSessionRecording: vi.fn(),
    };
    const load = vi.fn(async () => ph as never);
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [posthogWebAdapter({ apiKey: "test-project", load })],
      consent,
    });
    a.track("click", { target: "nav.home" });
    expect(load).not.toHaveBeenCalled();
    consent.dispatch({ type: "save", analytics: true, replay: false });
    a.track("click", { target: "nav.athletes" });
    await vi.waitFor(() => expect(ph.capture).toHaveBeenCalled());
    expect(load).toHaveBeenCalledTimes(1);
    const config = ph.init.mock.calls[0]![1];
    expect(config).toMatchObject({
      autocapture: false,
      capture_pageview: false,
      disable_session_recording: true,
      session_recording: { maskAllInputs: true, maskTextSelector: "*" },
      before_send: scrubPostHogUrls,
    });
    expect(ph.capture).toHaveBeenCalledWith("click", { target: "nav.athletes" });
    consent.dispatch({ type: "withdraw" });
    expect(ph.opt_out_capturing).toHaveBeenCalled();
  });

  it("posthog web: before_send drops search text and filters from every URL property", () => {
    const url = "https://console.example.test/athletes?q=Ahmed&f.team=tm_1&sort=name";
    const event = scrubPostHogUrls({
      uuid: "u",
      event: "click",
      properties: {
        $current_url: url,
        $pathname: "/athletes",
        $referrer: url,
        $initial_current_url: url,
        $initial_referrer: "$direct",
        target: "nav.home",
      },
      $set: { $current_url: url },
      $set_once: { $initial_current_url: url },
    } as never)!;
    const all = JSON.stringify(event);
    expect(all).not.toContain("Ahmed");
    expect(all).not.toContain("f.team");
    expect(event.properties.$current_url).toBe("https://console.example.test/athletes");
    expect(event.properties.$initial_referrer).toBe("$direct");
    expect(event.properties.target).toBe("nav.home");
    expect(scrubPostHogUrls(null)).toBeNull();
  });

  it("posthog native: a no-op without a client; gated with one", () => {
    expect(() =>
      posthogNativeAdapter().track({ name: "x", props: {}, context: {}, at: "", dropped: [] }),
    ).not.toThrow();
    const client: PostHogNativeLike = {
      capture: vi.fn(),
      screen: vi.fn(),
      identify: vi.fn(),
      reset: vi.fn(),
      optIn: vi.fn(),
      optOut: vi.fn(),
    };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [posthogNativeAdapter({ client })],
      consent,
    });
    a.screen("family.home");
    expect(client.screen).not.toHaveBeenCalled();
    expect(client.optOut).toHaveBeenCalled();
    consent.dispatch({ type: "accept_all" });
    a.screen("family.home");
    expect(client.screen).toHaveBeenCalledWith("family.home", { screen: "family.home" });
  });

  it("GA4: consent mode denied by default, no gtag before consent", () => {
    const win = {} as Window & { dataLayer?: unknown[] };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [ga4Adapter({ measurementId: "G-TEST", win, loadScript: false })],
      consent,
    });
    a.page("/pricing");
    expect(win.dataLayer).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/players/ath_1");
    const calls = (win.dataLayer ?? []).map((args) => Array.from(args as ArrayLike<unknown>));
    expect(calls[0]).toEqual([
      "consent",
      "default",
      {
        analytics_storage: "denied",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      },
    ]);
    expect(calls).toContainEqual(["consent", "update", { analytics_storage: "granted" }]);
    expect(calls).toContainEqual(["event", "page_view", { page_path: "/players/:id" }]);
  });
});

describe("advertising consent + ad pixels (row 20.16)", () => {
  const signUpLead = (e: TrackedEvent) =>
    e.name === "funnel_step" && e.props.step === "sign_up_started" ? "Lead" : null;

  it("advertising is its own yes: analytics alone never reaches an ad adapter", () => {
    const ads = recorder("analytics");
    const adAdapter: AnalyticsAdapter = { ...ads.adapter, id: "ad", category: "advertising" };
    const consent = createConsentStore();
    const a = createAnalytics({ catalog: ACADEMORIX_EVENTS, adapters: [adAdapter], consent });
    consent.dispatch({ type: "save", analytics: true, replay: false });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(ads.events).toHaveLength(0);
    consent.dispatch({ type: "save", analytics: false, replay: false, advertising: true });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(ads.events).toHaveLength(1);
    consent.dispatch({ type: "withdraw" });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(ads.events).toHaveLength(1);
  });

  it("a stored choice keeps advertising; an old record without it reads as no", () => {
    const raw = (advertising?: boolean) =>
      JSON.stringify({
        status: "set",
        policyVersion: 1,
        updatedAt: NOW.toISOString(),
        choices: { necessary: true, analytics: true, replay: false, advertising },
      });
    expect(readStoredConsent(raw(true), 1).choices.advertising).toBe(true);
    expect(readStoredConsent(raw(undefined), 1).choices.advertising).toBe(false);
    expect(allows(readStoredConsent(raw(undefined), 1), "advertising")).toBe(false);
  });

  it("Meta Pixel: nothing before consent, then PageView + mapped conversions with no props", () => {
    const win = {} as Window & { fbq?: ((...a: unknown[]) => void) & { queue?: unknown[] } };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [
        metaPixelAdapter({ pixelId: "123", conversion: signUpLead, win, loadScript: false }),
      ],
      consent,
    });
    a.page("/pricing");
    expect(win.fbq).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/pricing");
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    a.track("click", { target: "hero" });
    expect(win.fbq?.queue).toEqual([
      ["set", "autoConfig", false, "123"],
      ["init", "123"],
      ["consent", "grant"],
      ["track", "PageView"],
      ["track", "Lead"],
    ]);
  });

  it("Snap Pixel: nothing before consent, then PAGE_VIEW + SIGN_UP with no user data, and nothing after a withdrawal", () => {
    const win = {} as Window & { snaptr?: ((...a: unknown[]) => void) & { queue?: unknown[] } };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [
        snapPixelAdapter({
          pixelId: "snap-1",
          conversion: (e) => (signUpLead(e) ? "SIGN_UP" : null),
          win,
          loadScript: false,
        }),
      ],
      consent,
    });
    a.page("/pricing");
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(win.snaptr).toBeUndefined();
    consent.dispatch({ type: "save", analytics: true, replay: false, advertising: false });
    a.page("/pricing");
    expect(win.snaptr).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/pricing");
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" }, { dedupeId: "evt-1" });
    a.track("click", { target: "hero" });
    expect(win.snaptr?.queue).toEqual([
      ["init", "snap-1", {}],
      ["track", "PAGE_VIEW"],
      ["track", "SIGN_UP", { client_dedup_id: "evt-1" }],
    ]);
    consent.dispatch({ type: "reject_all" });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(win.snaptr?.queue).toHaveLength(3);
  });

  it("TikTok Pixel: consent held until the yes, page + ClickButton only, revoked on withdrawal", () => {
    const win = {} as Window & { ttq?: unknown[] & Record<string, unknown> };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [
        tiktokPixelAdapter({
          pixelId: "TT1",
          conversion: (e) => (signUpLead(e) ? "ClickButton" : null),
          win,
          loadScript: false,
        }),
      ],
      consent,
    });
    a.page("/pricing");
    expect(win.ttq).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/pricing");
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    a.track("click", { target: "hero" });
    expect([...(win.ttq ?? [])]).toEqual([
      ["holdConsent"],
      ["grantConsent"],
      ["page"],
      ["track", "ClickButton"],
    ]);
    consent.dispatch({ type: "reject_all" });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(win.ttq?.at(-1)).toEqual(["revokeConsent"]);
    expect(win.ttq).toHaveLength(5);
  });

  it("LinkedIn Insight: partner id set only after the yes, the mapped conversion with no properties", () => {
    const win = {} as Window & {
      _linkedin_data_partner_ids?: string[];
      lintrk?: ((...a: unknown[]) => void) & { q?: unknown[] };
    };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [
        linkedInInsightAdapter({
          partnerId: "999",
          conversion: (e) => (signUpLead(e) ? 4242 : null),
          win,
          loadScript: false,
        }),
      ],
      consent,
    });
    a.page("/pricing");
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(win._linkedin_data_partner_ids).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/pricing");
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    a.track("click", { target: "hero" });
    expect(win._linkedin_data_partner_ids).toEqual(["999"]);
    expect(win.lintrk?.q).toEqual([["track", { conversion_id: 4242 }]]);
    consent.dispatch({ type: "reject_all" });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(win.lintrk?.q).toHaveLength(1);
  });

  it("Google Ads: ad storage denied by default, conversion sent only after advertising yes", () => {
    const win = {} as Window & { dataLayer?: unknown[] };
    const consent = createConsentStore();
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [
        googleAdsAdapter({
          conversionId: "AW-1",
          conversion: (e) => (signUpLead(e) ? "abc" : null),
          win,
          loadScript: false,
        }),
      ],
      consent,
    });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    expect(win.dataLayer).toBeUndefined();
    consent.dispatch({ type: "save", analytics: false, replay: false, advertising: true });
    a.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    a.track("funnel_step", { step: "sign_up", surface: "landing" });
    const calls = (win.dataLayer ?? []).map((args) => Array.from(args as ArrayLike<unknown>));
    expect(calls[0]?.[1]).toBe("default");
    expect(calls).toContainEqual([
      "consent",
      "update",
      { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied" },
    ]);
    expect(calls.filter((c) => c[1] === "conversion")).toEqual([
      ["event", "conversion", { send_to: "AW-1/abc" }],
    ]);
  });
});

describe("<Trackable> (web)", () => {
  it("wraps onPress for React Aria children and keeps the original handler", () => {
    const local = recorder("local");
    const a = createAnalytics({
      catalog: ACADEMORIX_EVENTS,
      adapters: [local.adapter],
      consent: createConsentStore(),
    });
    const original = vi.fn();
    // A probe that "presses" itself during render — enough to prove the wiring without a DOM.
    function Probe({ onPress }: { onPress?: () => void }) {
      onPress?.();
      return <button type="button">Go</button>;
    }
    const html = renderToStaticMarkup(
      <AnalyticsProvider analytics={a}>
        <Trackable props={{ target: "cta.book_demo", area: "hero" }}>
          <Probe onPress={original} />
        </Trackable>
      </AnalyticsProvider>,
    );
    expect(html).toBe('<button type="button">Go</button>');
    expect(original).toHaveBeenCalledTimes(1);
    expect(local.events.map((e) => [e.name, e.props])).toEqual([
      ["click", { target: "cta.book_demo", area: "hero" }],
    ]);
  });
});
