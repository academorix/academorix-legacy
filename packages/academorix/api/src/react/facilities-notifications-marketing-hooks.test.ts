import { describe, expect, it } from "vitest";

import { cacheOptions, endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { facilityKeys } from "./facilities";
import { marketingKeys } from "./marketing";
import { notificationKeys } from "./notifications";

/*
 * F15: the facilities, notifications and marketing hooks come from the generator. This pins what screens, the
 * live-refresh map and the optimistic "mark as read" rely on: the root every read sits under, the roots each
 * write refreshes (the lists the hand-written helpers carried), and the reads that must never be kept.
 */

const F = endpointSpecs.facilities;
const N = endpointSpecs.notifications;
const M = endpointSpecs.marketing;
const roots = (spec: Parameters<typeof invalidationKeys>[0]) =>
  invalidationKeys(spec).map((k) => k[0]);

describe("facilities", () => {
  it("the generated reads keep the keys the hand helper described", () => {
    const q = { from: "2026-11-01T00:00:00Z", to: "2026-11-02T00:00:00Z" } as never;
    expect(endpointKey(F.facilityBookings, q)).toEqual([...facilityKeys.bookings(q)]);
    expect(endpointKey(F.facilityUtilisation, q)).toEqual([...facilityKeys.utilisation(q)]);
    for (const spec of [F.bookableFacilities, F.myFacilityBookings, F.venues])
      expect(endpointKey(spec)[0]).toBe("facilities");
  });

  it("no facilities read is special-category, so none is dropped early (gcTime unchanged)", () => {
    for (const spec of [F.facilityBookings, F.facilityUtilisation, F.venues])
      expect(cacheOptions(spec)).toEqual({});
  });

  it("every write refreshes facilities, the agenda and the commerce reads (a member hire makes an order)", () => {
    const expected = ["facilities", "schedule", "admin", "commerce", "orders", "audit"];
    for (const w of [
      F.updateFacility,
      F.subdivideFacility,
      F.addFacilityBlock,
      F.removeFacilityBlock,
      F.setFacilitySettings,
      F.createFacilityBooking,
      F.cancelFacilityBooking,
      F.bookFacility,
      F.cancelMyFacilityBooking,
      F.createFacilityHireSeries,
      F.skipFacilityHireOccurrence,
      F.cancelFacilityHireSeries,
      F.settleFacilityDeposit,
      F.saveVenueDraft,
      F.publishVenue,
      F.restoreVenueVersion,
    ])
      expect(roots(w)).toEqual(expected);
  });
});

describe("notifications", () => {
  it("the inbox keeps the exact key the optimistic mark-as-read patches by prefix", () => {
    expect(endpointKey(N.notifications, {})).toEqual([...notificationKeys.inbox()]);
    expect(endpointKey(N.notifications, { folder: "all" } as never).slice(0, 2)).toEqual([
      "notifications",
      "inbox",
    ]);
  });

  it("the badge counts stay a hand-written read on the exact key the optimistic update writes", () => {
    expect(notificationKeys.counts).toEqual(["notifications", "counts"]);
    expect(N).not.toHaveProperty("notificationCounts");
  });

  it("the member's reads sit under notifications and the console reads under admin", () => {
    expect(endpointKey(N.notificationPreferences)[0]).toBe("notifications");
    for (const spec of [N.adminNotificationSettings, N.adminAudienceOptions, N.adminDeliveryLog])
      expect(endpointKey(spec)[0]).toBe("admin");
  });

  it("a member's write refreshes the notifications root (and an RSVP the schedule reads)", () => {
    for (const w of [
      N.retryBackgroundJob,
      N.updateNotificationPreferences,
      N.registerPushDevice,
      N.testNotificationChannel,
    ])
      expect(roots(w)).toEqual(["notifications"]);
    expect(roots(N.actOnNotification)).toEqual(["notifications", "events", "event", "family"]);
  });

  it("a console write refreshes the admin root; a send also the inbox and the announcements", () => {
    for (const w of [N.updateNotificationDefaults, N.retryDelivery, N.saveNotificationTemplateCopy])
      expect(roots(w)).toContain("admin");
    expect(roots(N.sendAnnouncement)).toEqual(
      expect.arrayContaining(["admin", "notifications", "announcements"]),
    );
    // a console write does not refresh the member's own inbox
    expect(roots(N.retryDelivery)).not.toContain("notifications");
  });
});

describe("marketing", () => {
  it("every write refreshes the whole marketing root and nothing else", () => {
    for (const w of [
      M.createCampaign,
      M.updateCampaign,
      M.scheduleCampaign,
      M.approveCampaign,
      M.cancelCampaign,
      M.testSendCampaign,
      M.createAudience,
      M.updateAudience,
      M.createMarketingTemplate,
      M.updateMarketingTemplate,
      M.createAutomation,
      M.updateAutomation,
      M.setAutomationStatus,
      M.saveSite,
      M.publishSite,
      M.updateMarketingSettings,
      M.recordMarketingConsent,
      M.setMyMarketingConsent,
      M.updateSmsProvider,
      M.setSmsCredentials,
      M.verifySmsProvider,
      M.applyReferralReward,
      M.createShortLink,
      M.revokeShortLink,
    ]) {
      expect(roots(w)).toEqual(["marketing"]);
      expect(w.idempotent).toBe(true);
    }
  });

  it("the lists keep the keys the hand helper described", () => {
    expect(endpointKey(M.campaigns, {})).toEqual([...marketingKeys.campaigns()]);
    expect(endpointKey(M.marketingReport, {})).toEqual([...marketingKeys.report()]);
    expect(endpointKey(M.referrals, {})).toEqual([...marketingKeys.referrals()]);
    expect(endpointKey(M.campaign, { campaignId: "cmp_1" }).slice(0, 2)).toEqual(
      marketingKeys.campaign("cmp_1").slice(0, 2),
    );
  });

  it("the consent views are never kept once unused", () => {
    for (const spec of [M.personMarketingConsent, M.myMarketingConsent])
      expect(cacheOptions(spec)).toEqual({ gcTime: 0, meta: { persist: false } });
    expect(cacheOptions(M.campaigns)).toEqual({});
  });
});
