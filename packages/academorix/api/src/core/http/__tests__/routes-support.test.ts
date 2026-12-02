import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { SUPPORT_ROUTES } from "../routes-support";

/* Member side of the ticket lifecycle (row 2.50): the routes forward ids, keys and bodies only. */

function ctx() {
  const support = {
    listTickets: vi.fn(async () => ({ items: [], nextCursor: null })),
    getTicket: vi.fn(async () => ({ ticket: { id: "stk_1" }, messages: [] })),
    postTicketMessage: vi.fn(async () => ({ id: "stm_1" })),
    closeTicket: vi.fn(async () => ({ id: "stk_1", status: "closed" })),
  };
  const c = {
    enc: { support },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, support };
}

describe("support ticket routes (row 2.50)", () => {
  it("list: sends only the filters that are set", async () => {
    const { c, support } = ctx();
    await SUPPORT_ROUTES.supportTickets!.impl(c)();
    expect(support.listTickets).toHaveBeenLastCalledWith({});
    await SUPPORT_ROUTES.supportTickets!.impl(c)({ status: "open", limit: 20 });
    expect(support.listTickets).toHaveBeenLastCalledWith({ status: "open", limit: 20 });
  });

  it("reply: the id goes in the path, the key in the header, the body alone in the payload", async () => {
    const { c, support } = ctx();
    await SUPPORT_ROUTES.postSupportTicketMessage!.impl(c)({
      idempotencyKey: "k1",
      id: "stk_1",
      body: "Thanks",
    });
    expect(support.postTicketMessage).toHaveBeenCalledWith("stk_1", {
      idempotencyKey: "k1",
      body: "Thanks",
    });
  });

  it("close: forwards the idempotency key", async () => {
    const { c, support } = ctx();
    const r = await SUPPORT_ROUTES.closeSupportTicket!.impl(c)({
      idempotencyKey: "k2",
      id: "stk_1",
    });
    expect(support.closeTicket).toHaveBeenCalledWith("stk_1", { idempotencyKey: "k2" });
    expect(r.status).toBe("closed");
  });
});
