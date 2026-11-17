import { notificationIntent, type NotificationIntent } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { AuthData } from "./auth-data";
import { handOffAuthority, handOffIntents } from "./notify-handoff";
import type { EmitIntents } from "./notify-intents";
import { authAs } from "./synthetic-auth";

const intent = (n: number): NotificationIntent =>
  notificationIntent("documents", "document_expiring", {
    dedupeKey: `test:${n}`,
    recipientUserId: "usr_sentinel-recipient-never-printed",
    title: "Passport expires soon",
    body: "Upload a new copy.",
    createdAt: "2026-11-17T08:00:00.000Z",
    data: { documentId: "doc_x", athleteId: "ath_x", expiresOn: "2026-12-01", threshold: 14 },
  });

function fakeEmit(outcome: "ok" | Error) {
  const calls: Array<{ count: number; authData: AuthData | undefined }> = [];
  const emit: EmitIntents = async (req, opts) => {
    calls.push({ count: req.intents.length, authData: opts?.authData });
    if (outcome !== "ok") throw outcome;
    return {};
  };
  return { emit, calls };
}

describe("handOffAuthority", () => {
  it("the caller's own AuthData wins; a tenant id makes a synthetic one; neither means none", () => {
    const as = authAs({ tenantID: "ten_a" });
    expect(handOffAuthority({ as, tenantId: "ten_b" })).toBe(as);
    expect(handOffAuthority({ tenantId: "ten_b" })?.tenantID).toBe("ten_b");
    expect(handOffAuthority({})).toBeNull();
  });
});

describe("handOffIntents", () => {
  it("sends nothing and says so when there are no intents", async () => {
    const { emit, calls } = fakeEmit("ok");
    expect(await handOffIntents(emit, [], { service: "documents" })).toBe(true);
    expect(calls).toEqual([]);
  });

  it("inside a request the caller's AuthData travels with the call", async () => {
    const { emit, calls } = fakeEmit("ok");
    const as = authAs({ tenantID: "ten_a" });
    expect(await handOffIntents(emit, [intent(1), intent(2)], { service: "documents", as })).toBe(
      true,
    );
    expect(calls).toEqual([{ count: 2, authData: as }]);
  });

  it("from an event the tenant comes from the event; with neither, no AuthData is sent", async () => {
    const fromEvent = fakeEmit("ok");
    await handOffIntents(fromEvent.emit, [intent(1)], { service: "documents", tenantId: "ten_b" });
    expect(fromEvent.calls[0]?.authData?.tenantID).toBe("ten_b");
    const bare = fakeEmit("ok");
    await handOffIntents(bare.emit, [intent(1)], { service: "documents" });
    expect(bare.calls[0]?.authData).toBeUndefined();
  });

  it("a failed hand-off is logged by class only and never thrown", async () => {
    const logged: Array<{ message: string; fields: Record<string, string> }> = [];
    const { emit } = fakeEmit(
      new RangeError("recipient usr_sentinel-recipient-never-printed not found"),
    );
    const ok = await handOffIntents(emit, [intent(1)], {
      service: "documents",
      warn: (message, fields) => logged.push({ message, fields }),
    });
    expect(ok).toBe(false);
    expect(logged).toEqual([
      { message: "documents: notification hand-off failed", fields: { error: "RangeError" } },
    ]);
    expect(JSON.stringify(logged)).not.toContain("usr_sentinel-recipient");
  });
});
