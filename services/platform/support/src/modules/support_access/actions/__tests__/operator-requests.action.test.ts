import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { ImpersonationRequestRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { isSpecialRoute } from "../../../support/functions/policy.function";
import { supportWorld, type SupportWorld } from "../../../../contracts/testing/test-world";

/*
 * ACA-2445: the Ops workbench's request log reads one academy's served requests, newest first and
 * page by page, for roster `support` only; special-category routes show only their service.
 */
describe("operator request log", () => {
  let A: SupportWorld;
  let B: SupportWorld;
  let C: SupportWorld;
  const sessions = { A: "", B: "" };

  const seed = async (w: SupportWorld, rows: { path: string; service: string; at: number }[]) => {
    const session = newPublicId("impersonationSession");
    const grant = newPublicId("supportGrant");
    await withGlobal(await getOrm(), async (em) => {
      for (const r of rows)
        em.create(ImpersonationRequestRow, {
          id: newPublicId("event") as never,
          sessionId: session as never,
          grantId: grant as never,
          operatorUserId: w.operator.userID as never,
          memberUserId: w.owner.userID as never,
          tenantId: w.tenantId as never,
          service: r.service,
          endpoint: "x",
          method: "GET",
          path: r.path,
          outcome: "ok",
          startedAt: new Date(r.at),
          endedAt: new Date(r.at + 40),
        });
      await em.flush();
    });
    return session as string;
  };

  beforeAll(async () => {
    A = await supportWorld("rqla");
    B = await supportWorld("rqlb");
    C = await supportWorld("rqlc");
    const t = Date.now() - 60_000;
    sessions.A = await seed(A, [
      { service: "people", path: "/people/athletes", at: t },
      { service: "medical", path: "/medical/profiles/x", at: t + 1000 },
      { service: "scheduling", path: "/scheduling/events", at: t + 2000 },
    ]);
    // B's rows interleave with A's in time, so a missing tenant filter would show them on A's page.
    sessions.B = await seed(B, [
      { service: "people", path: "/people/guardians", at: t },
      { service: "people", path: "/people/athletes/b-only", at: t + 1500 },
    ]);
    // Every special-category shape the activity view hides.
    await seed(C, [
      { service: "medical", path: "/medical/cards/1", at: t },
      { service: "safety", path: "/safety/safeguarding/cases/9", at: t + 100 },
      { service: "safety", path: "/safety/cases/9/notes", at: t + 200 },
      { service: "care", path: "/care/clinical", at: t + 300 },
      { service: "messaging", path: "/messaging/messages/oversee/t1", at: t + 400 },
      { service: "people", path: "/people/athletes/medicalish", at: t + 500 },
    ]);
  });

  it("is not_found for anyone off the support roster", async () => {
    await expect(
      support.operatorTenantRequests({ id: A.tenantId }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("lists only this academy's requests, newest first, special routes redacted", async () => {
    const r = await support.operatorTenantRequests({ id: A.tenantId }, { authData: A.operator });
    expect(r.entries.map((e) => e.route)).toEqual([
      "/scheduling/events",
      "/medical/…",
      "/people/athletes",
    ]);
    expect(r.entries[1]).toMatchObject({ redacted: true, service: "medical", outcome: "ok" });
    expect(r.nextCursor).toBeNull();
  });

  it("an operator read for academy A never returns academy B's rows, and the other way round", async () => {
    // Read A in pages of one, so the cursor walks every row A has, across B's interleaved times.
    const seenA: { route: string; sessionId: string }[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i++) {
      const page = await support.operatorTenantRequests(
        { id: A.tenantId, limit: 1, ...(cursor ? { cursor } : {}) },
        { authData: B.operator },
      );
      seenA.push(...page.entries);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(seenA).toHaveLength(3);
    expect(seenA.every((e) => e.sessionId === sessions.A)).toBe(true);
    expect(seenA.map((e) => e.route)).not.toContain("/people/guardians");
    expect(seenA.map((e) => e.route)).not.toContain("/people/athletes/b-only");

    const b = await support.operatorTenantRequests({ id: B.tenantId }, { authData: A.operator });
    expect(b.entries.map((e) => e.route)).toEqual(["/people/athletes/b-only", "/people/guardians"]);
    expect(b.entries.every((e) => e.sessionId === sessions.B)).toBe(true);
  });

  it("an unknown or malformed academy id is not found, never another academy's log", async () => {
    await expect(
      support.operatorTenantRequests({ id: "nope" }, { authData: A.operator }),
    ).rejects.toMatchObject({ code: "not_found" });
    const unknown = await support.operatorTenantRequests(
      { id: newPublicId("tenant") },
      { authData: A.operator },
    );
    expect(unknown.entries).toEqual([]);
  });

  it("special-category routes show only their service", async () => {
    const r = await support.operatorTenantRequests({ id: C.tenantId }, { authData: A.operator });
    const byPath = r.entries.map((e) => [e.service, e.route, e.redacted]);
    expect(byPath).toEqual([
      ["people", "/people/athletes/medicalish", false],
      ["messaging", "/messaging/…", true],
      ["care", "/care/…", true],
      ["safety", "/safety/…", true],
      ["safety", "/safety/…", true],
      ["medical", "/medical/…", true],
    ]);
    for (const e of r.entries.filter((x) => x.redacted)) {
      expect(e.route).not.toMatch(/cases|clinical|oversee|cards|\d/);
    }
  });

  it("isSpecialRoute: the rule the log and the activity view share", () => {
    expect(isSpecialRoute("medical", "/medical/anything")).toBe(true);
    expect(isSpecialRoute("safety", "/safety/safeguarding/x")).toBe(true);
    expect(isSpecialRoute("safety", "/safety/cases")).toBe(true);
    expect(isSpecialRoute("care", "/care/clinical/7")).toBe(true);
    expect(isSpecialRoute("messaging", "/messaging/messages/oversee")).toBe(true);
    expect(isSpecialRoute("people", "/people/athletes/medicalish")).toBe(false);
    expect(isSpecialRoute("scheduling", "/scheduling/events")).toBe(false);
  });

  it("pages with the cursor", async () => {
    const first = await support.operatorTenantRequests(
      { id: A.tenantId, limit: 2 },
      { authData: A.operator },
    );
    expect(first.entries).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await support.operatorTenantRequests(
      { id: A.tenantId, limit: 2, cursor: first.nextCursor! },
      { authData: A.operator },
    );
    expect(second.entries.map((e) => e.route)).toEqual(["/people/athletes"]);
  });

  it("the ticket queue filters by academy", async () => {
    await expect(
      support.operatorTickets({ academy: "nope" }, { authData: A.operator }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const q = await support.operatorTickets({ academy: B.tenantId }, { authData: A.operator });
    expect(q.items.every((x) => x.tenantId === B.tenantId)).toBe(true);
  });
});
