import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, queries) must
 * not change, pinned on the hand-written endpoints BEFORE the move and run again after it. For
 * getTicket (member rule, kept in the handler):
 *   - no active academy is failed_precondition, and a caller inside a support session is
 *     permission_denied, both before the ticket id is looked at;
 *   - the visibility rule stays in the body: the filer, the academy's owners and admins read it;
 *     another member of the academy, another academy and a bad or unknown id are not_found;
 *   - the answer's shape (the top-level keys, the summary, the thread, the file requests) and
 *     the server's `can`.
 * For apiKeyRequests (settings.tenant.edit at no scope, ACA-949):
 *   - no active academy is failed_precondition and a member without the permission is
 *     permission_denied, both before the key id is looked at;
 *   - a malformed key id is not_found for an owner; the answer keeps its keys.
 * Volatile fields (ids, times) are never compared across runs.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

const keys = (o: object) => Object.keys(o).sort();

const MESSAGE = "The order test's opening message";

let A: SupportWorld;
let B: SupportWorld;
/** A second coach of academy A: a member, not the filer, not an owner or admin. */
let otherCoach: AuthData;

const file = async (w: SupportWorld) =>
  (
    await support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "console",
        route: "/schedule",
        category: "problem",
        message: MESSAGE,
        appVersion: "1.0.0",
        locale: "en",
      },
      { authData: w.coach },
    )
  ).id;

const get = (id: string, who: AuthData) => support.getTicket({ id }, { authData: who });

const insideSession = (a: AuthData): AuthData => ({
  ...a,
  actingFor: {
    operatorUserID: A.operator.userID,
    operatorName: "Sam Support",
    grantID: "sag_x",
    grantScope: "academy",
    sessionID: "ims_x",
    special: false,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  },
});

beforeAll(async () => {
  A = await supportWorld("stkdecla");
  B = await supportWorld("stkdeclb");
  otherCoach = authAs({
    tenantID: A.tenantId,
    name: "Other Coach",
    grants: [grant("coach", A.rootPath)],
  });
});

describe("getTicket: who is refused, and in which order", () => {
  it("no active academy is failed_precondition, before the id is looked at", async () => {
    const id = await file(A);
    const noAcademy = authAs({ tenantID: null, userID: A.coach.userID, name: "Coach Carter" });
    expect(await code(get(id, noAcademy))).toBe("failed_precondition");
    expect(await code(get("not-a-ticket", noAcademy))).toBe("failed_precondition");
    // An operator outside any academy is not let in by this member route either.
    expect(await code(get(id, A.operator))).toBe("failed_precondition");
  });

  it("inside a support session is permission_denied, before the id is looked at", async () => {
    const id = await file(A);
    for (const who of [A.owner, A.coach]) {
      expect(await code(get(id, insideSession(who)))).toBe("permission_denied");
      expect(await code(get("not-a-ticket", insideSession(who)))).toBe("permission_denied");
    }
  });

  it("another member of the academy (not owner / admin) is not_found", async () => {
    const id = await file(A);
    expect(await code(get(id, otherCoach))).toBe("not_found");
  });

  it("another academy's owner, admin and coach are not_found", async () => {
    const id = await file(A);
    for (const who of [B.owner, B.admin, B.coach]) {
      expect(await code(get(id, who))).toBe("not_found");
    }
  });

  it("an id that is not a ticket id, or an unknown ticket, is not_found", async () => {
    expect(await code(get("not-a-ticket", A.owner))).toBe("not_found");
    expect(await code(get(newPublicId("supportTicket"), A.owner))).toBe("not_found");
    expect(await code(get(newPublicId("supportTicket"), A.coach))).toBe("not_found");
  });
});

describe("getTicket: the answer", () => {
  it("the filer reads it: the shape, mine, can, the opening message first", async () => {
    const id = await file(A);
    const d = await get(id, A.coach);
    expect(keys(d)).toEqual(["fileRequests", "messages", "ticket"]);
    expect(keys(d.ticket)).toEqual(
      [
        "can",
        "category",
        "closedAt",
        "createdAt",
        "id",
        "mine",
        "preview",
        "route",
        "status",
        "surface",
        "updatedAt",
      ].sort(),
    );
    expect(d.ticket).toMatchObject({
      id,
      status: "open",
      category: "problem",
      surface: "console",
      route: "/schedule",
      preview: MESSAGE,
      closedAt: null,
      mine: true,
      can: { reply: true, close: true },
    });
    expect(d.fileRequests).toEqual([]);
    expect(d.messages.map((m) => keys(m))).toEqual([
      ["authorKind", "authorName", "body", "createdAt", "fileRefs", "id"].sort(),
    ]);
    expect(d.messages.at(0)).toMatchObject({
      id,
      authorKind: "member",
      authorName: "",
      body: MESSAGE,
      fileRefs: [],
    });
  });

  it("the academy's owner and admin read it, not as theirs", async () => {
    const id = await file(A);
    for (const who of [A.owner, A.admin]) {
      const d = await get(id, who);
      expect(keys(d)).toEqual(["fileRequests", "messages", "ticket"]);
      expect(d.ticket).toMatchObject({ id, mine: false, can: { reply: true, close: true } });
      expect(d.messages.map((m) => m.body)).toEqual([MESSAGE]);
    }
  });

  it("the thread follows replies in order; a closed ticket offers nothing", async () => {
    const id = await file(A);
    await support.operatorReply(
      { id, idempotencyKey: idem(), body: "An operator answer" },
      { authData: A.operator },
    );
    await support.postTicketMessage(
      { id, idempotencyKey: idem(), body: "A member follow-up" },
      { authData: A.coach },
    );
    const d = await get(id, A.coach);
    expect(d.ticket.status).toBe("open");
    expect(d.messages.map((m) => [m.authorKind, m.body])).toEqual([
      ["member", MESSAGE],
      ["operator", "An operator answer"],
      ["member", "A member follow-up"],
    ]);
    expect(d.messages.at(2)?.authorName).toBe("Coach Carter");

    await support.closeTicket({ id, idempotencyKey: idem() }, { authData: A.coach });
    const closed = await get(id, A.owner);
    expect(closed.ticket.status).toBe("closed");
    expect(closed.ticket.closedAt).not.toBeNull();
    expect(closed.ticket.can).toEqual({ reply: false, close: false });
    expect(closed.messages).toHaveLength(3);
  });
});

describe("apiKeyRequests: who is refused, and in which order", () => {
  const read = (keyId: string, who: AuthData) =>
    support.apiKeyRequests({ keyId }, { authData: who });

  it("no active academy is failed_precondition, before the key id is looked at", async () => {
    const noAcademy = authAs({ tenantID: null, userID: A.owner.userID, name: "Owner" });
    expect(await code(read(newPublicId("apiKey"), noAcademy))).toBe("failed_precondition");
    expect(await code(read("not-a-key", noAcademy))).toBe("failed_precondition");
  });

  it("a member without settings.tenant.edit is permission_denied, before the key id", async () => {
    for (const who of [A.coach, otherCoach]) {
      expect(await code(read(newPublicId("apiKey"), who))).toBe("permission_denied");
      expect(await code(read("not-a-key", who))).toBe("permission_denied");
    }
  });

  it("a malformed key id is not_found for an owner or admin", async () => {
    for (const who of [A.owner, A.admin]) {
      expect(await code(read("not-a-key", who))).toBe("not_found");
    }
  });

  it("an unknown key reads empty, with the answer's keys", async () => {
    const r = await read(newPublicId("apiKey"), A.owner);
    expect(keys(r)).toEqual(["entries", "meter", "nextCursor"]);
    expect(r.entries).toEqual([]);
    expect(r.nextCursor).toBeNull();
    expect(r.meter).toEqual({ last24h: 0, last30d: 0, failed30d: 0 });
  });
});
