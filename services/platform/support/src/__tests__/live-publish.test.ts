import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { idem } from "../../../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../../live/src/infra/topics";
import { support } from "~encore/clients";

import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * `record-changed` v1: after each committed write, support publishes a live notice (ids only)
 * so console tables refresh. One test per resource proves the publish; no PII in any message.
 */

describe("live-publish: support_ticket", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let W: SupportWorld;

  beforeEach(async () => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    W = await supportWorld("splive");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("createTicket publishes support_ticket create", async () => {
    spy.mockClear(); // Clear setup publishes from test world

    const t = await support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "mobile",
        route: "/schedule/calendar",
        category: "problem",
        message: "The schedule does not load for me",
        appVersion: "2.3.0",
        locale: "ar",
      },
      { authData: W.coach },
    );
    expect(t.id).toMatch(/^stk_/);
    expect(t.status).toBe("open");

    // Find support_ticket creates in the spy calls.
    const ticketCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "support_ticket" && call[0].op === "create",
    );
    expect(ticketCreates.length).toBeGreaterThan(0);

    // One ticket change → one record-changed publish.
    const msg = ticketCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "support_ticket",
        id: t.id,
        op: "create",
      }),
    );
    // scopePath is the tenant root path.
    expect(msg.scopePath).toBe(W.rootPath);

    // No PII in the message.
    const payload = JSON.stringify(ticketCreates);
    expect(payload).not.toContain("Coach Carter");
    expect(payload).not.toContain("The schedule does not load for me");
  });

  it("permission denied publishes no support_ticket", async () => {
    spy.mockClear(); // Clear setup publishes

    // An impersonation session cannot create tickets (refuseInsideSession).
    const inside = {
      ...W.owner,
      actingFor: {
        operatorUserID: W.operator.userID,
        operatorName: "Sam Support",
        grantID: "sag_x",
        grantScope: "academy",
        sessionID: "ims_x",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };

    await expect(
      support.createTicket(
        {
          idempotencyKey: idem(),
          surface: "console",
          route: "/schedule/calendar",
          category: "problem",
          message: "Operator cannot create tickets inside session",
          appVersion: "1.0.0",
          locale: "en",
        },
        { authData: inside },
      ),
    ).rejects.toThrow(/not available under support access/);

    // No support_ticket publish should have happened.
    const ticketCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "support_ticket",
    );
    expect(ticketCalls.length).toBe(0);
  });
});
