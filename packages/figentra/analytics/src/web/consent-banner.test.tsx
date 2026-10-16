import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { createConsentStore } from "../core/consent";
import { ACADEMORIX_EVENTS } from "../core/events";
import { createAnalytics, type TrackedEvent } from "../core/tracker";
import { AnalyticsProvider, useConsent } from "../react/context";
import { DEFAULT_CONSENT_COPY, Preferences } from "./consent-banner";

/** The banner's actions, as `useConsent()` hands them to the buttons (no DOM needed). */
function bannerActions() {
  const events: TrackedEvent[] = [];
  const consent = createConsentStore();
  const analytics = createAnalytics({
    catalog: ACADEMORIX_EVENTS,
    adapters: [{ id: "rec", category: "local", track: (e) => events.push(e) }],
    consent,
  });
  let actions: ReturnType<typeof useConsent> | undefined;
  function Probe() {
    actions = useConsent();
    return null;
  }
  renderToStaticMarkup(
    <AnalyticsProvider analytics={analytics}>
      <Probe />
    </AnalyticsProvider>,
  );
  if (!actions) throw new Error("probe did not render");
  return { actions, consent, events };
}

describe("consent banner choices", () => {
  it("Accept all grants marketing; Reject all denies everything", () => {
    const { actions, consent, events } = bannerActions();
    actions.acceptAll();
    expect(consent.get().choices).toEqual({
      necessary: true,
      analytics: true,
      replay: true,
      marketing: true,
    });
    actions.rejectAll();
    expect(consent.get().choices).toEqual({
      necessary: true,
      analytics: false,
      replay: false,
      marketing: false,
    });
    expect(events.map((e) => e.props.marketing)).toEqual([true, false]);
  });

  it("Choose → save keeps analytics and marketing separate", () => {
    const { actions, consent } = bannerActions();
    actions.save(true, false, false);
    expect(consent.get().choices).toMatchObject({ analytics: true, marketing: false });
    actions.save(false, false, true);
    expect(consent.get().choices).toMatchObject({ analytics: false, marketing: true });
    actions.save(true, false); // a surface without the marketing toggle never grants it
    expect(consent.get().choices.marketing).toBe(false);
  });

  it("the Choose panel offers separate analytics and marketing switches", () => {
    const render = (analytics: boolean, marketing: boolean) =>
      renderToStaticMarkup(
        <Preferences
          analytics={analytics}
          copy={DEFAULT_CONSENT_COPY}
          decided={false}
          headingRef={{ current: null }}
          marketing={marketing}
          offerReplay={false}
          replay={false}
          titleId="t"
          onAcceptAll={() => undefined}
          onAnalytics={() => undefined}
          onBack={() => undefined}
          onMarketing={() => undefined}
          onReplay={() => undefined}
          onSave={() => undefined}
        />,
      );
    const html = render(true, false);
    expect(html).toContain(DEFAULT_CONSENT_COPY.analytics);
    expect(html).toContain(DEFAULT_CONSENT_COPY.marketing);
    expect(html).toContain("Meta, TikTok, LinkedIn and Google");
    expect(html).not.toContain(DEFAULT_CONSENT_COPY.replay);
    // Analytics then marketing, each a real switch input (keyboard + screen reader via React Aria).
    const switches = (markup: string) =>
      (markup.match(/<input[^>]*role="switch"[^>]*>/g) ?? []).map((s) => s.includes('checked=""'));
    expect(switches(html)).toEqual([true, false]);
    expect(switches(render(false, true))).toEqual([false, true]);
  });
});
