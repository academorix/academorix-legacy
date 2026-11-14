import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { notifications, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { forgetLocalIdempotency } from "../../lib/idempotency";
import { idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { idempotencyStore } from "./cache";
import { intentsPort } from "./core";
import { BroadcastRow } from "./entities";
import { getOrm } from "./orm";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * An emergency alert that was stored but never handed to notifications is "Not sent": staff see
 * it (with Send again / Discard), coaches and families never do, it has no roll-call, it can't be
 * acknowledged or closed, and the audit says it wasn't sent. "Send again" delivers it once per
 * recipient and makes it visible; "Discard" closes it for good. A retry of the send with the same
 * key finds the stored broadcast even when the idempotency record is gone.
 */

let w: CareWorld;
let B: CareWorld;
beforeAll(async () => {
  w = await careWorld("unsent");
  B = await careWorld("unsentb");
});

const alert = (eventId: string, title: string) => ({
  idempotencyKey: idem(),
  kind: "security",
  title,
  message: "The main gate is closed for now. Everyone stays inside until staff say so.",
  eventIds: [eventId],
  cancelSessions: false,
});

/** Send once with the hand-off failing: the call fails, the alert is stored as "Not sent". */
async function sendFailing(req: ReturnType<typeof alert>, as: AuthData = w.owner) {
  const spy = vi
    .spyOn(intentsPort, "emit")
    .mockRejectedValueOnce(new Error("notifications unavailable"));
  try {
    const e = await safety.sendEmergencyBroadcast(req, { authData: as }).then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toMatchObject({ code: "unavailable", message: "The alert was not sent. Try again." });
  } finally {
    spy.mockRestore();
  }
  const list = await safety.emergencyBroadcasts({ authData: w.owner });
  const b = list.broadcasts.find((x) => x.title === req.title);
  expect(b).toBeDefined();
  return b!;
}

const guardianAlerts = async (id: string) =>
  (await notifications.notifications({}, { authData: w.guardian })).items.filter(
    (n) => n.kind === "emergency_alert" && n.data.broadcastId === id,
  );

const broadcastsTitled = async (title: string) =>
  withTenant(await getOrm(), w.owner, (em) => em.count(BroadcastRow, { title }));

describe("an alert that was stored but not sent", () => {
  it("is 'Not sent' for staff, invisible to coaches and families, with no roll-call", async () => {
    const eventId = await soonSession(w, 30);
    const b = await sendFailing(alert(eventId, "Gate closed — unsent"));
    expect(b).toMatchObject({ notifiedAt: null, discardedAt: null, closedAt: null });
    expect(b.rollCall).toMatchObject({ total: 0, acknowledged: 0 });
    expect(b.recipients.length).toBeGreaterThan(0);

    // Families: no alert in their list, no open-alert count, nothing to acknowledge.
    expect(
      (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
    ).not.toContain(b.id);
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(0);
    expect(
      await code(
        safety.acknowledgeEmergency(
          { idempotencyKey: idem(), broadcastId: b.id, status: "safe" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(await guardianAlerts(b.id)).toEqual([]);
    // Coaches: not an active alert on the session, and not readable.
    const s = await safety.sessionSafety({ eventId }, { authData: w.headCoach });
    expect(s.activeAlerts.map((x) => x.id)).not.toContain(b.id);
    // Staff: readable, but it can't be closed as if it went out.
    expect(
      (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).notifiedAt,
    ).toBeNull();
    expect(
      await code(
        safety.closeEmergencyBroadcast({ idempotencyKey: idem(), id: b.id }, { authData: w.owner }),
      ),
    ).toBe("failed_precondition");
  });

  it("'Send again' delivers it once per recipient and makes it visible", async () => {
    const eventId = await soonSession(w, 40);
    const b = await sendFailing(alert(eventId, "Gate closed — send again"));
    const sent = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(sent.notifiedAt).not.toBeNull();
    expect(sent.rollCall.total).toBe(b.recipients.length);
    // A second press sends nobody anything twice.
    await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(await guardianAlerts(b.id)).toHaveLength(1);
    expect(
      (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
    ).toContain(b.id);
    const s = await safety.sessionSafety({ eventId }, { authData: w.headCoach });
    expect(s.activeAlerts.map((x) => x.id)).toContain(b.id);
    // Once sent it can't be discarded, only closed.
    expect(
      await code(
        safety.discardEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await safety.closeEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
  });

  it("'Discard' closes it for good: it never reaches families and can't be sent again", async () => {
    const eventId = await soonSession(w, 50);
    const b = await sendFailing(alert(eventId, "Gate closed — discard"));
    const d = await safety.discardEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(d.discardedAt).not.toBeNull();
    expect(d.closedAt).not.toBeNull();
    expect(d.notifiedAt).toBeNull();
    expect(
      await code(
        safety.resendEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
    ).not.toContain(b.id);
    expect(await guardianAlerts(b.id)).toEqual([]);
    // Only people who may send alerts may discard one.
    expect(
      await code(
        safety.discardEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("a retry with the same key after the idempotency record is gone finds the same broadcast", async () => {
    const eventId = await soonSession(w, 60);
    const req = alert(eventId, "Gate closed — lost record");
    const b = await sendFailing(req);
    await idempotencyStore.delete({
      tenant: w.tenantId,
      op: "sendEmergencyBroadcast",
      key: req.idempotencyKey,
    });
    forgetLocalIdempotency(idempotencyStore);
    const again = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
    expect(again.id).toBe(b.id);
    expect(again.notifiedAt).not.toBeNull();
    expect(await broadcastsTitled(req.title)).toBe(1);
    expect(await guardianAlerts(b.id)).toHaveLength(1);
  });

  it("a read-only academy still sends, and it is marked sent", async () => {
    const eventId = await soonSession(w, 70);
    const b = await safety.sendEmergencyBroadcast(alert(eventId, "Gate closed — read-only"), {
      authData: { ...w.owner, tenantReadOnly: true },
    });
    expect(b.notifiedAt).not.toBeNull();
    expect(await guardianAlerts(b.id)).toHaveLength(1);
  });
});

describe("tenant isolation of Send again and Discard", () => {
  it("tenant B can't send again or discard tenant A's unsent alert", async () => {
    const eventId = await soonSession(w, 80);
    const b = await sendFailing(alert(eventId, "Gate closed — isolation"));
    for (const call of [safety.resendEmergencyBroadcast, safety.discardEmergencyBroadcast])
      expect(await code(call({ idempotencyKey: idem(), id: b.id }, { authData: B.owner }))).toBe(
        "not_found",
      );
    const still = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(still).toMatchObject({ notifiedAt: null, discardedAt: null, closedAt: null });
    expect(await guardianAlerts(b.id)).toEqual([]);
  });
});
