import { describe, expect, it } from "vitest";

import { createConsentStore } from "../core/consent";
import { ACADEMORIX_EVENTS } from "../core/events";
import { createAnalytics, type AnalyticsAdapter } from "../core/tracker";
import { linkedinInsightAdapter, metaPixelAdapter, tiktokPixelAdapter } from "./ad-pixels";

type Win = Window & Record<string, unknown>;

function run(adapter: (win: Win) => AnalyticsAdapter) {
  const win = {} as Win;
  const consent = createConsentStore();
  const a = createAnalytics({ catalog: ACADEMORIX_EVENTS, adapters: [adapter(win)], consent });
  const trial = () =>
    a.track("trial_started", { plan: "none", trial_days: 15, locale: "en", utm_source: "x" });
  return { win, consent, a, trial };
}

describe("ad pixels", () => {
  it("Meta: nothing before consent; PageView and StartTrial after; revoke on withdraw", () => {
    const { win, consent, a, trial } = run((w) =>
      metaPixelAdapter({ pixelId: "123", win: w, loadScript: false }),
    );
    a.page("/");
    trial();
    expect(win.fbq).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/pricing");
    trial();
    const queue = (win.fbq as unknown as { queue: unknown[][] }).queue;
    expect(queue).toEqual([
      ["consent", "grant"],
      ["init", "123"],
      ["track", "PageView"],
      ["track", "StartTrial"],
    ]);
    consent.dispatch({ type: "withdraw" });
    trial();
    expect(queue.at(-1)).toEqual(["consent", "revoke"]);
  });

  it("analytics consent alone never loads a pixel; marketing alone does", () => {
    for (const make of [
      (w: Win) => metaPixelAdapter({ pixelId: "123", win: w, loadScript: false }),
      (w: Win) => tiktokPixelAdapter({ pixelId: "TT1", win: w, loadScript: false }),
      (w: Win) => linkedinInsightAdapter({ partnerId: "9", win: w, loadScript: false }),
    ]) {
      const { win, consent, a, trial } = run(make);
      consent.dispatch({ type: "save", analytics: true, replay: true });
      a.page("/");
      trial();
      expect(Object.keys(win)).toEqual([]);
      consent.dispatch({ type: "save", analytics: false, replay: false, marketing: true });
      expect(Object.keys(win).length).toBeGreaterThan(0);
    }
  });

  it("Meta: a re-grant after withdrawal tells the pixel grant again", () => {
    const { win, consent, trial } = run((w) =>
      metaPixelAdapter({ pixelId: "123", win: w, loadScript: false }),
    );
    consent.dispatch({ type: "accept_all" });
    consent.dispatch({ type: "save", analytics: true, replay: false, marketing: false });
    trial();
    consent.dispatch({ type: "save", analytics: true, replay: false, marketing: true });
    trial();
    const queue = (win.fbq as unknown as { queue: unknown[][] }).queue;
    expect(queue.slice(2)).toEqual([
      ["consent", "revoke"],
      ["consent", "grant"],
      ["track", "StartTrial"],
    ]);
  });

  it("TikTok: withdrawing marketing calls revokeConsent and stops sends", () => {
    const { win, consent, trial } = run((w) =>
      tiktokPixelAdapter({ pixelId: "TT1", win: w, loadScript: false }),
    );
    consent.dispatch({ type: "accept_all" });
    consent.dispatch({ type: "save", analytics: true, replay: false, marketing: false });
    trial();
    consent.dispatch({ type: "accept_all" });
    expect(Array.from(win.ttq as unknown[])).toEqual([["revokeConsent"], ["grantConsent"]]);
  });

  it("TikTok: queues page and StartTrial only after consent", () => {
    const { win, consent, a, trial } = run((w) =>
      tiktokPixelAdapter({ pixelId: "TT1", win: w, loadScript: false }),
    );
    trial();
    expect(win.ttq).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    a.page("/");
    trial();
    expect(Array.from(win.ttq as unknown[])).toEqual([["page"], ["track", "StartTrial"]]);
  });

  it("LinkedIn: the trial conversion fires only when a conversion id is set", () => {
    const { win, consent, trial } = run((w) =>
      linkedinInsightAdapter({ partnerId: "999", conversionId: "42", win: w, loadScript: false }),
    );
    trial();
    expect(win.lintrk).toBeUndefined();
    consent.dispatch({ type: "accept_all" });
    trial();
    expect(win._linkedin_data_partner_ids).toEqual(["999"]);
    expect((win.lintrk as unknown as { q: unknown[] }).q).toEqual([
      ["track", { conversion_id: 42 }],
    ]);
    const bare = run((w) =>
      linkedinInsightAdapter({ partnerId: "999", win: w, loadScript: false }),
    );
    bare.consent.dispatch({ type: "accept_all" });
    bare.trial();
    expect((bare.win.lintrk as unknown as { q: unknown[] }).q).toEqual([]);
  });
});
