import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emptyInAppDraft,
  inAppFieldErrors,
  inAppPreview,
  inAppReady,
  inAppSchedule,
  percentOf,
  toInAppInput,
  type InAppDraft,
} from "../in-app-model";

const NOW = new Date("2026-12-01T08:00:00.000Z");
const SAMPLE = { first_name: "First name", academy_name: "Elite FC", team_name: "Team" };

const banner = (over: Partial<InAppDraft> = {}): InAppDraft => {
  const d = emptyInAppDraft(NOW, "Open day banner");
  d.copy.en = { title: "Open day", body: "Hi {{first_name}}, join us at {{academy_name}}" };
  d.copy.ar = { title: "يوم مفتوح", body: "انضموا إلينا" };
  return { ...d, ...over };
};

describe("in-app compose model (R1-100)", () => {
  it("makes a bulk in-app-only campaign with the written languages and the spec", () => {
    const input = toInAppInput(
      banner({ ctaUrl: "/schedule", ctaLabel: { en: "See", ar: "", ru: "" } }),
    );
    assert.equal(input.kind, "bulk");
    assert.deepEqual(input.channels, ["in_app"]);
    assert.equal(input.abTest, null);
    assert.deepEqual(Object.keys(input.content.default), ["en", "ar"]);
    assert.equal(input.inApp?.format, "banner");
    assert.deepEqual(input.inApp?.cta, { label: { en: "See" }, url: "/schedule" });
    assert.ok(inAppReady(banner(), NOW));
  });

  it("gives the website bar no audience and always a close button", () => {
    const d = banner({ format: "website_bar", audienceId: "aud_x", dismissible: false });
    d.copy.en.body = "Summer camp is open";
    const input = toInAppInput(d);
    assert.equal(input.audienceId, null);
    assert.equal(input.inApp?.dismissible, true);
  });

  it("refuses a personalisation field on the public website bar, and in the preview drops it", () => {
    const d = banner({ format: "website_bar" });
    assert.ok(inAppFieldErrors(d, NOW).has("publicFields"));
    assert.equal(inAppPreview(d, "en", SAMPLE).body, "Hi , join us at");
  });

  it("previews with sample labels only, never a child's name", () => {
    const d = banner();
    d.copy.en.body = "Hi {{first_name}}, {{child_name}} is invited";
    assert.ok(inAppFieldErrors(d, NOW).has("fields"));
    assert.equal(inAppReady(d, NOW), false);
    const p = inAppPreview(banner(), "en", SAMPLE);
    assert.equal(p.body, "Hi First name, join us at Elite FC");
  });

  it("marks a missing end, an end before the start and a window over 90 days", () => {
    assert.ok(inAppFieldErrors(banner({ endsAt: null }), NOW).has("ends"));
    assert.equal(
      inAppFieldErrors(banner({ format: "inbox_card", endsAt: null }), NOW).has("ends"),
      false,
    );
    assert.ok(
      inAppFieldErrors(
        banner({ startsAt: "2026-12-05T08:00:00.000Z", endsAt: "2026-12-04T08:00:00.000Z" }),
        NOW,
      ).has("endsBeforeStart"),
    );
    assert.ok(inAppFieldErrors(banner({ endsAt: "2027-06-01T08:00:00.000Z" }), NOW).has("tooLong"));
  });

  it("limits a banner's body, needs a pop-up title and a safe, named button", () => {
    const long = banner();
    long.copy.en.body = "x".repeat(141);
    assert.ok(inAppFieldErrors(long, NOW).has("bodyLength"));
    const pop = banner({ format: "popup" });
    pop.copy.ar.title = "";
    assert.ok(inAppFieldErrors(pop, NOW).has("popupTitle"));
    const bad = banner({ ctaUrl: "javascript:alert(1)" });
    const e = inAppFieldErrors(bad, NOW);
    assert.ok(e.has("ctaUrl"));
    assert.ok(e.has("ctaLabel"));
  });

  it("sends at its start when that is ahead, else now; percentages are safe", () => {
    assert.deepEqual(inAppSchedule(banner(), NOW), { kind: "now" });
    assert.deepEqual(inAppSchedule(banner({ startsAt: "2026-12-03T08:00:00.000Z" }), NOW), {
      kind: "at",
      at: "2026-12-03T08:00:00.000Z",
    });
    assert.equal(percentOf(1, 3), 33.3);
    assert.equal(percentOf(1, 0), 0);
  });
});
