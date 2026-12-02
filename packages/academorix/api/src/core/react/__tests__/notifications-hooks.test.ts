import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { notificationKeys } from "../notifications";

/*
 * ACA-183: the notification center's reads and plain writes are generated. Every read, the
 * member's own and the console's, sits under "notifications" (so a message or a job write that
 * refreshes it does not reach the "admin" dashboards); the optimistic read marker keeps writing to
 * the exact counts and inbox keys.
 */

const E = endpointSpecs.notifications;
const gen = readFileSync(
  new URL("../../generated/hooks/notifications.ts", import.meta.url),
  "utf8",
);
const src = readFileSync(new URL("../notifications.tsx", import.meta.url), "utf8");

describe("generated notifications hooks", () => {
  it("every read sits under notifications, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("notifications");
  });

  it("notificationKeys are the generated keys, so the optimistic marker reaches them", () => {
    expect(notificationKeys.counts).toEqual(endpointKey(E.notificationCounts, {}));
    expect(notificationKeys.inbox()[0]).toBe("notifications");
    expect(notificationKeys.inbox()[1]).toBe("inbox");
    expect(notificationKeys.adminSettings[0]).toBe("notifications");
    expect(notificationKeys.deliveryLog({ status: "failed" })).toEqual(
      endpointKey(E.adminDeliveryLog, { status: "failed" }),
    );
  });

  it("every write refreshes notifications; a send also announcements; an RSVP the schedule", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(12);
    for (const w of writes.filter((s) => s !== E.sendEmailBrandingTest))
      expect(invalidationKeys(w)[0]).toEqual(["notifications"]);
    expect(invalidationKeys(E.sendAnnouncement)).toContainEqual(["announcements"]);
    expect(invalidationKeys(E.actOnNotification)).toEqual(
      expect.arrayContaining([["events"], ["event"], ["family"]]),
    );
  });

  it("the sample email to yourself changes no cached read: its resource has no read", () => {
    expect(E.sendEmailBrandingTest.resource).toBe("emailBrandingTest");
    expect(invalidationKeys(E.sendEmailBrandingTest)).toEqual([["emailBrandingTest"]]);
    expect(Object.values(E).filter((s) => s.resource === "emailBrandingTest")).toEqual([
      E.sendEmailBrandingTest,
    ]);
  });

  it("the jobs poll is the generated read: its key sits under notifications and takes the caller's interval", () => {
    expect(endpointKey(E.backgroundJobsFor, {})).toEqual(["notifications", "jobs", {}]);
    expect(notificationKeys.jobs).toEqual(endpointKey(E.backgroundJobsFor, {}));
    expect(notificationKeys.jobs[0]).toBe(notificationKeys.all[0]);
    expect(gen).toContain("useBackgroundJobsFor = (enabled = true, extra:");
    expect(src).not.toMatch(/useQuery\(\{\s*queryKey: notificationKeys\.jobs/);
  });

  it("marking read is the generated write with the optimistic marker, not a hand-written mutation", () => {
    expect(gen).toContain("useMarkNotificationsMutation");
    expect(gen).toMatch(/useMarkNotificationsMutation = <C = unknown>/);
    expect(src).toContain("useMarkNotificationsMutation(");
    expect(src).not.toContain("useNotificationWrite");
  });

  it("the counts poll every minute and the audience options stay fresh for five", () => {
    expect(gen).toContain("refetchInterval: 60000");
    expect(gen).toContain("staleTime: 300000");
  });

  it("the hand file keeps what cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src).toContain("useMarkNotifications");
  });
});
