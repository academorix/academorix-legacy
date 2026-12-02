import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem, testSlug } from "#lib/testing";
import { onAccountErasedSupport } from "../modules/support/listeners/account-erasure.listener";
import { ERASED_AUTHOR_NAME } from "../modules/support/functions/member-erasure-rules.function";
import { withPrivileged } from "../modules/support/services/store.service";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * ACA-3116 (HIGH: privacy, release gate): an erased account leaves no readable support text.
 * Written for `encore test`, not run on the box.
 *
 *   erased member   their own tickets go in every academy, with every message and file request on
 *                   them; a message they wrote on someone else's ticket stays with the name
 *                   "Deleted user", an empty body and no file refs; their assignee / sender links
 *                   on rows that stay are cleared
 *   other member    a colleague's ticket keeps its own words, the operator's ask and its request
 *   other academy   another academy's tickets are untouched; the member's own ticket there goes
 *   redelivery      changes nothing (zero counts)
 */

/** Every support row whose text contains `marker`, across academies (the test's privileged read). */
const textRows = (marker: string) =>
  withPrivileged((em) =>
    em.execute<{ src: string }[]>(
      `SELECT 'ticket' AS src FROM support_tickets WHERE message LIKE ?
       UNION ALL SELECT 'message' FROM support_ticket_messages WHERE body LIKE ? OR author_name LIKE ?`,
      [`%${marker}%`, `%${marker}%`, `%${marker}%`],
    ),
  );

const ticketExists = (id: string) =>
  withPrivileged(async (em) => {
    const r = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM support_tickets WHERE id = ?::uuid`,
      [fromPublicId("supportTicket", id)],
    );
    return Number(r[0]?.n ?? 0) > 0;
  });

const fileRequestsOn = (ticketId: string) =>
  withPrivileged(async (em) => {
    const r = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM support_file_requests WHERE ticket_id = ?::uuid`,
      [fromPublicId("supportTicket", ticketId)],
    );
    return Number(r[0]?.n ?? 0);
  });

describe("support: an erased account leaves no readable support text (ACA-3116)", () => {
  let A: SupportWorld;
  let B: SupportWorld;
  /** The erased member: A's owner, also a member of academy B. */
  let erased: AuthData;
  let erasedInB: AuthData;
  const secret = testSlug("ERASEME");
  const keep = testSlug("KEEPME");

  const file = (by: AuthData, message: string) =>
    support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "console",
        route: "/billing",
        category: "billing",
        message,
        appVersion: "1.0.0",
        locale: "en",
      },
      { authData: by },
    );

  const say = (by: AuthData, id: string, body: string) =>
    support.postTicketMessage({ id, idempotencyKey: idem(), body }, { authData: by });

  beforeAll(async () => {
    A = await supportWorld("erza");
    B = await supportWorld("erzb");
    erased = A.owner;
    erasedInB = { ...B.owner, userID: A.owner.userID };
  });

  it("removes the member's tickets, messages and file requests in every academy and nothing else", async () => {
    // The erased member's own ticket in A: their words, a follow-up, the operator's answer and ask.
    const own = await file(erased, `My invoice ${secret} is wrong`);
    await say(erased, own.id, `Phone me on ${secret}`);
    await support.operatorReply(
      { id: own.id, idempotencyKey: idem(), body: "We are on it" },
      { authData: A.operator },
    );
    await support.operatorRequestFile(
      { id: own.id, idempotencyKey: idem(), body: "Please send the receipt" },
      { authData: A.operator },
    );
    expect(await fileRequestsOn(own.id)).toBe(1);

    // A colleague's ticket in A, which the erased owner answered.
    const colleague = await file(A.coach, `Coach asks ${keep}`);
    await say(A.coach, colleague.id, `Coach adds ${keep}`);
    const answer = await say(erased, colleague.id, `Owner answers ${secret}`);
    const ask = await support.operatorRequestFile(
      { id: colleague.id, idempotencyKey: idem(), body: `Operator asks ${keep}` },
      { authData: A.operator },
    );
    // Links that stay on the colleague's rows: the erased member as assignee and as sender.
    await withPrivileged((em) =>
      em.execute(`UPDATE support_tickets SET assignee_user_id = ?::uuid WHERE id = ?::uuid`, [
        fromPublicId("user", erased.userID),
        fromPublicId("supportTicket", colleague.id),
      ]),
    );
    await withPrivileged((em) =>
      em.execute(`UPDATE support_file_requests SET sent_by = ?::uuid WHERE id = ?::uuid`, [
        fromPublicId("user", erased.userID),
        fromPublicId("supportFileRequest", ask.request.id),
      ]),
    );

    // The same person's ticket in academy B, and B's own member's ticket.
    const ownInB = await file(erasedInB, `B invoice ${secret}`);
    const otherInB = await file(B.coach, `B coach ${keep}`);

    expect((await textRows(secret)).length).toBeGreaterThan(0);

    const r = await onAccountErasedSupport({ version: 1, userId: erased.userID });
    expect(r).toMatchObject({
      academies: 2,
      tickets: 2,
      // own ticket in A: follow-up, operator answer, operator ask
      messages: 3,
      fileRequests: 1,
      messagesCleared: 1,
      assigneesCleared: 1,
      sendersCleared: 1,
    });

    // No readable support text of the erased member is left anywhere.
    expect(await textRows(secret)).toEqual([]);
    expect(await ticketExists(own.id)).toBe(false);
    expect(await ticketExists(ownInB.id)).toBe(false);
    expect(await fileRequestsOn(own.id)).toBe(0);

    // The colleague's ticket stays whole; the erased member's answer is an empty "Deleted user".
    const seen = await support.getTicket({ id: colleague.id }, { authData: A.coach });
    expect(seen.messages.map((m) => m.body)).toEqual([
      `Coach asks ${keep}`,
      `Coach adds ${keep}`,
      "",
      `Operator asks ${keep}`,
    ]);
    const cleared = seen.messages.find((m) => m.id === answer.id);
    expect(cleared).toMatchObject({ authorName: ERASED_AUTHOR_NAME, body: "", fileRefs: [] });
    expect(seen.fileRequests.map((f) => f.id)).toEqual([ask.request.id]);
    const links = await withPrivileged((em) =>
      em.execute<{ assignee: string | null; sender: string | null }[]>(
        `SELECT t.assignee_user_id::text AS assignee, f.sent_by::text AS sender
           FROM support_tickets t JOIN support_file_requests f ON f.ticket_id = t.id
          WHERE t.id = ?::uuid`,
        [fromPublicId("supportTicket", colleague.id)],
      ),
    );
    expect(links).toEqual([{ assignee: null, sender: null }]);

    // The other academy's member keeps their ticket and its words.
    const b = await support.getTicket({ id: otherInB.id }, { authData: B.coach });
    expect(b.messages[0]?.body).toBe(`B coach ${keep}`);
    expect((await textRows(keep)).length).toBe(4);
  });

  it("a redelivery changes nothing", async () => {
    const again = await onAccountErasedSupport({ version: 1, userId: erased.userID });
    expect(again).toEqual({
      academies: 0,
      tickets: 0,
      messages: 0,
      fileRequests: 0,
      messagesCleared: 0,
      assigneesCleared: 0,
      sendersCleared: 0,
    });
  });

  it("another version of the message is ignored", async () => {
    const t = await file(A.coach, `Still here ${keep}`);
    const r = await onAccountErasedSupport({
      version: 2,
      userId: A.coach.userID,
    } as unknown as Parameters<typeof onAccountErasedSupport>[0]);
    expect(r.tickets).toBe(0);
    expect(await ticketExists(t.id)).toBe(true);
  });
});
