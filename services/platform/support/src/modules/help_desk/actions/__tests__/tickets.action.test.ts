import { beforeAll, describe, expect, it } from "vitest";
import { notifications, support } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../../lib/testing";
import { supportWorld, type SupportWorld } from "../../../../contracts/testing/test-world";

/*
 * Support ticket lifecycle (row 2.50): tenant B is not_found on A's ticket, an operator reply
 * reaches the member's inbox (without the body), and closed tickets refuse messages.
 */
describe("support tickets", () => {
  let A: SupportWorld;
  let B: SupportWorld;

  const file = (w: SupportWorld) =>
    support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "console",
        route: "/billing?x=1",
        category: "billing",
        message: "An invoice shows the wrong total",
        appVersion: "1.0.0",
        locale: "en",
      },
      { authData: w.coach },
    );

  beforeAll(async () => {
    A = await supportWorld("stka");
    B = await supportWorld("stkb");
  });

  it("the filer and the academy's owner list it; another member does not", async () => {
    const t = await file(A);
    const mine = await support.listTickets({}, { authData: A.coach });
    expect(mine.items.map((x) => x.id)).toContain(t.id);
    expect(mine.items.find((x) => x.id === t.id)).toMatchObject({ status: "open", mine: true });
    const owner = await support.listTickets({}, { authData: A.owner });
    expect(owner.items.find((x) => x.id === t.id)?.mine).toBe(false);
    const other = await support.listTickets({}, { authData: B.owner });
    expect(other.items.map((x) => x.id)).not.toContain(t.id);
  });

  it("tenant B gets not_found on A's ticket for get, message and close", async () => {
    const t = await file(A);
    await expect(support.getTicket({ id: t.id }, { authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      support.postTicketMessage(
        { id: t.id, idempotencyKey: idem(), body: "hello" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      support.closeTicket({ id: t.id, idempotencyKey: idem() }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("another member's ticket: a branch-only owner / admin cannot reply or close; the root admin can (ACA-2451)", async () => {
    const t = await file(A);
    const branch = (role: string) =>
      authAs({ tenantID: A.tenantId, grants: [grant(role, `${A.rootPath}.branch_one`)] });
    for (const who of [branch("admin"), branch("owner")]) {
      await expect(
        support.postTicketMessage(
          { id: t.id, idempotencyKey: idem(), body: "Looking into it" },
          { authData: who },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
      await expect(
        support.closeTicket({ id: t.id, idempotencyKey: idem() }, { authData: who }),
      ).rejects.toMatchObject({ code: "permission_denied" });
    }
    // Nothing changed: the ticket is still open with no reply.
    const still = await support.getTicket({ id: t.id }, { authData: A.coach });
    expect(still.ticket.status).toBe("open");
    expect(still.messages).toHaveLength(1);
    // The academy's admin at the root replies and closes it.
    await support.postTicketMessage(
      { id: t.id, idempotencyKey: idem(), body: "Looking into it" },
      { authData: A.admin },
    );
    const closed = await support.closeTicket(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.admin },
    );
    expect(closed.status).toBe("closed");
  });

  it("the filer replies to and closes their own ticket with no academy-wide permission", async () => {
    const t = await file(A);
    const reply = await support.postTicketMessage(
      { id: t.id, idempotencyKey: idem(), body: "One more detail" },
      { authData: A.coach },
    );
    expect(reply.authorKind).toBe("member");
    const closed = await support.closeTicket(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.coach },
    );
    expect(closed.status).toBe("closed");
  });

  it("an operator reply waits on the member and reaches their inbox without the body", async () => {
    const t = await file(A);
    const reply = await support.operatorReply(
      { id: t.id, idempotencyKey: idem(), body: "We fixed the total — secret detail" },
      { authData: A.operator },
    );
    expect(reply.authorKind).toBe("operator");
    const detail = await support.getTicket({ id: t.id }, { authData: A.coach });
    expect(detail.ticket.status).toBe("waiting_on_member");
    expect(detail.messages.map((m) => m.authorKind)).toEqual(["member", "operator"]);

    const inbox = await notifications.notifications({}, { authData: A.coach });
    const n = inbox.items.find(
      (x) => x.kind === "support_ticket_replied" && x.data.ticketId === t.id,
    );
    expect(n).toBeDefined();
    expect(`${n!.title} ${n!.body}`).not.toContain("secret detail");

    await support.postTicketMessage(
      { id: t.id, idempotencyKey: idem(), body: "Thanks, looks right now" },
      { authData: A.coach },
    );
    expect((await support.getTicket({ id: t.id }, { authData: A.coach })).ticket.status).toBe(
      "open",
    );
  });

  it("close is idempotent and a closed ticket refuses messages", async () => {
    const t = await file(A);
    const closed = await support.closeTicket(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.coach },
    );
    expect(closed).toMatchObject({ status: "closed", can: { reply: false, close: false } });
    const again = await support.closeTicket(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.coach },
    );
    expect(again.status).toBe("closed");
    await expect(
      support.postTicketMessage(
        { id: t.id, idempotencyKey: idem(), body: "one more thing" },
        { authData: A.coach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      support.operatorReply(
        { id: t.id, idempotencyKey: idem(), body: "late reply" },
        { authData: A.operator },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("operator routes are not_found for anyone off the roster", async () => {
    await expect(support.operatorTickets({}, { authData: A.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    const t = await file(A);
    const q = await support.operatorTickets({ status: "open" }, { authData: A.operator });
    expect(q.items.find((x) => x.id === t.id)?.tenantId).toBe(A.tenantId);
    const r = await support.operatorResolveTicket(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.operator },
    );
    expect(r.status).toBe("resolved");
  });
});
