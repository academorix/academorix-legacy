import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { ImpersonationRequestRow } from "./entities";
import { getOrm } from "./orm";
import { supportWorld, type SupportWorld } from "./test-world";

/*
 * ACA-2445: the Ops workbench's request log reads one academy's served requests, newest first and
 * page by page, for roster `support` only; special-category routes show only their service.
 */
describe("operator request log", () => {
  let A: SupportWorld;
  let B: SupportWorld;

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
  };

  beforeAll(async () => {
    A = await supportWorld("rqla");
    B = await supportWorld("rqlb");
    const t = Date.now() - 60_000;
    await seed(A, [
      { service: "people", path: "/people/athletes", at: t },
      { service: "medical", path: "/medical/profiles/x", at: t + 1000 },
      { service: "scheduling", path: "/scheduling/events", at: t + 2000 },
    ]);
    await seed(B, [{ service: "people", path: "/people/guardians", at: t }]);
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
