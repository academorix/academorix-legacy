import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { notificationKeys } from "./notifications";

/*
 * ACA-183: the notification center's reads and plain writes are generated. The member's own reads
 * sit under "notifications" and the console's under "admin"; the optimistic read marker keeps
 * writing to the exact counts and inbox keys.
 */

const E = endpointSpecs.notifications;
const gen = readFileSync(new URL("../generated/hooks/notifications.ts", import.meta.url), "utf8");
const src = readFileSync(new URL("./notifications.tsx", import.meta.url), "utf8");

describe("generated notifications hooks", () => {
  it("every read sits under notifications or admin, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(["notifications", "admin"]).toContain(endpointKey(s, {})[0]);
  });

  it("notificationKeys are the generated keys, so the optimistic marker reaches them", () => {
    expect(notificationKeys.counts).toEqual(endpointKey(E.notificationCounts, {}));
    expect(notificationKeys.inbox()[0]).toBe("notifications");
    expect(notificationKeys.inbox()[1]).toBe("inbox");
    expect(notificationKeys.adminSettings[0]).toBe("admin");
    expect(notificationKeys.deliveryLog({ status: "failed" })).toEqual(
      endpointKey(E.adminDeliveryLog, { status: "failed" }),
    );
  });

  it("every write refreshes notifications; a send also announcements; an RSVP the schedule", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(10);
    for (const w of writes) expect(invalidationKeys(w)[0]).toEqual(["notifications"]);
    expect(invalidationKeys(E.sendAnnouncement)).toContainEqual(["announcements"]);
    expect(invalidationKeys(E.actOnNotification)).toEqual(
      expect.arrayContaining([["events"], ["event"], ["family"]]),
    );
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
