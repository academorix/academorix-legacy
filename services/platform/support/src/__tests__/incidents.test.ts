import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../../service-kit/auth-data";
import { authAs, idem } from "../../../service-kit/testing";
import { getOrm } from "../database/orm";
import { operatorWithCapabilities } from "../contracts/testing/test-world";

/*
 * Platform incidents (R1-108d, ACA-1054): roster `support` declares and posts updates, every
 * operator reads, anyone else gets `not_found`; the words carry no personal data; a resolved
 * incident takes no more updates; the updates are append-only in the database; each write is on
 * the operator trail.
 */

/** The refusal as `<encore code>/<stable code>`, or "ok". */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (typeof e !== "object" || e === null) return `thrown/${String(e)}`;
    const code = "code" in e ? String(e.code) : "-";
    return `${code}/${errorCodeOf("details" in e ? e.details : undefined) ?? "-"}`;
  }
};

describe("platform incidents (ACA-1054)", () => {
  let oncall: AuthData;
  let reader: AuthData;

  beforeAll(async () => {
    oncall = await operatorWithCapabilities(["support"], { name: "Olga Oncall" });
    reader = await operatorWithCapabilities(["releases"], { name: "Rami Reader" });
  });

  // `over` is whatever a client might send, so the refusals below reach the rule unchanged.
  const declare = (a: AuthData, over: object = {}) =>
    support.declareOperatorIncident(
      {
        idempotencyKey: idem(),
        title: "Sign-in is slow",
        severity: "major",
        areas: ["console", "api"],
        body: "Sign-in takes 20 seconds or more. We are looking at it.",
        ...over,
      },
      { authData: a },
    );

  it("declares an incident with its first update, open, on the trail", async () => {
    const inc = await declare(oncall);
    expect(inc).toMatchObject({
      title: "Sign-in is slow",
      severity: "major",
      status: "investigating",
      areas: ["api", "console"],
      declaredByName: "Olga Oncall",
      resolvedAt: null,
      updateCount: 1,
    });
    expect(inc.id).toMatch(/^inc_/);
    const one = await support.operatorIncident({ id: inc.id }, { authData: reader });
    expect(one.updates).toHaveLength(1);
    expect(one.updates[0]).toMatchObject({ status: "investigating", postedByName: "Olga Oncall" });
    const conn = (await getOrm()).em.fork().getConnection();
    const trail = await conn.execute(
      `SELECT action FROM operator_tenant_log WHERE action = 'incident.declared' AND body LIKE ?`,
      [`${inc.id}%`],
    );
    expect(trail).toHaveLength(1);
  });

  it("the same idempotency key declares once", async () => {
    const key = idem();
    const body = {
      idempotencyKey: key,
      title: "Video uploads fail",
      severity: "minor" as const,
      areas: ["video" as const],
      body: "Uploads stop at 99 percent.",
    };
    const a = await support.declareOperatorIncident(body, { authData: oncall });
    const b = await support.declareOperatorIncident(body, { authData: oncall });
    expect(b.id).toBe(a.id);
  });

  it("posts updates, keeps the severity unless changed, and closes on resolved", async () => {
    const inc = await declare(oncall);
    const identified = await support.postOperatorIncidentUpdate(
      { id: inc.id, idempotencyKey: idem(), status: "identified", body: "A slow database query." },
      { authData: oncall },
    );
    expect(identified).toMatchObject({ status: "identified", severity: "major", updateCount: 2 });
    const resolved = await support.postOperatorIncidentUpdate(
      {
        id: inc.id,
        idempotencyKey: idem(),
        status: "resolved",
        severity: "minor",
        body: "Fixed: sign-in is back to normal.",
      },
      { authData: oncall },
    );
    expect(resolved).toMatchObject({ status: "resolved", severity: "minor", updateCount: 3 });
    expect(resolved.resolvedAt).not.toBeNull();
    expect(
      await outcome(
        support.postOperatorIncidentUpdate(
          { id: inc.id, idempotencyKey: idem(), status: "investigating", body: "Again?" },
          { authData: oncall },
        ),
      ),
    ).toBe("failed_precondition/support_incident_resolved");
  });

  it("lists open incidents before resolved ones and filters by state", async () => {
    const open = await declare(oncall, { title: "Push notifications are late" });
    const all = await support.operatorIncidents({}, { authData: reader });
    const firstResolved = all.items.findIndex((i) => i.status === "resolved");
    const openAt = all.items.findIndex((i) => i.id === open.id);
    expect(openAt).toBeGreaterThanOrEqual(0);
    expect(firstResolved === -1 || openAt < firstResolved).toBe(true);
    const onlyOpen = await support.operatorIncidents({ state: "open" }, { authData: reader });
    expect(onlyOpen.items.every((i) => i.resolvedAt === null)).toBe(true);
    const onlyResolved = await support.operatorIncidents(
      { state: "resolved" },
      { authData: reader },
    );
    expect(onlyResolved.items.every((i) => i.resolvedAt !== null)).toBe(true);
  });

  it("refuses personal data", async () => {
    expect(await outcome(declare(oncall, { body: "Ask the owner on sam@example.test" }))).toBe(
      "invalid_argument/support_incident_personal_data",
    );
    expect(await outcome(declare(oncall, { title: "Call 050 123 4567" }))).toBe(
      "invalid_argument/support_incident_personal_data",
    );
  });

  it("an operator without support reads but cannot declare or post", async () => {
    const inc = await declare(oncall);
    expect(await outcome(declare(reader))).toBe("not_found/support_not_found");
    expect(
      await outcome(
        support.postOperatorIncidentUpdate(
          { id: inc.id, idempotencyKey: idem(), status: "identified", body: "Found it." },
          { authData: reader },
        ),
      ),
    ).toBe("not_found/support_not_found");
    expect(await outcome(support.operatorIncident({ id: inc.id }, { authData: reader }))).toBe(
      "ok",
    );
  });

  it("someone who is not an operator reads nothing", async () => {
    const member = authAs({ tenantID: null, name: "Not Operator" });
    expect(await outcome(support.operatorIncidents({}, { authData: member }))).toMatch(
      /^not_found/,
    );
  });

  it("an unknown or malformed id is not_found", async () => {
    expect(
      await outcome(support.operatorIncident({ id: "inc_nope" }, { authData: reader })),
    ).toMatch(/^not_found/);
  });

  it("the updates are append-only in the database", async () => {
    await declare(oncall);
    const conn = (await getOrm()).em.fork().getConnection();
    await expect(
      conn.execute(`UPDATE platform_incident_updates SET body = 'rewritten'`),
    ).rejects.toThrow(/append-only/);
    await expect(conn.execute(`DELETE FROM platform_incident_updates`)).rejects.toThrow(
      /append-only/,
    );
  });
});
