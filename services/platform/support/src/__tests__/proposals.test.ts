import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../../service-kit/auth-data";
import { idem } from "../../../service-kit/testing";
import { getOrm } from "../database/orm";
import { utcDay } from "../modules/support/actions/proposal-rule";
import { operatorWithCapabilities, supportWorld } from "../contracts/testing/test-world";

/*
 * Ops proposals (R1-32c, ACA-1015): roster `billing` writes and moves them, every operator reads,
 * anyone else gets `not_found`; the totals come from the charges, never the form; the moves follow
 * the list; the history is append-only in the database; each write is on the academy's trail with
 * ids and statuses only.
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

const inDays = (n: number) => utcDay(Date.now() + n * 86_400_000);

describe("ops proposals (ACA-1015)", () => {
  let seller: AuthData;
  let reader: AuthData;
  let owner: AuthData;
  let tenantId: string;

  beforeAll(async () => {
    const w = await supportWorld("prp");
    tenantId = w.tenantId;
    owner = w.owner;
    seller = await operatorWithCapabilities(["billing"], { name: "Sara Sales" });
    reader = await operatorWithCapabilities(["support"], { name: "Rami Reader" });
  });

  // `over` is whatever a client might send, so the refusals below reach the rule unchanged.
  const create = (a: AuthData, over: object = {}) =>
    support.createOperatorProposal(
      {
        idempotencyKey: idem(),
        tenantId,
        plan: "pro",
        billedPlan: "pro",
        period: "month",
        currency: "AED",
        athletes: 80,
        academies: 1,
        branches: 1,
        staffLogins: 4,
        addOns: [],
        priceBookVersion: "2026.11",
        charges: [
          { key: "plan", cadence: "period", amountMinor: 49_900 },
          { key: "athletes", cadence: "monthly", amountMinor: 1_500 },
        ],
        validUntil: inDays(30),
        note: "Two pitches, starts in January.",
        ...over,
      },
      { authData: a },
    );

  it("writes a draft with totals from the charges, on the academy's trail", async () => {
    const p = await create(seller, { periodMinor: 1 });
    expect(p).toMatchObject({
      tenantId,
      plan: "pro",
      status: "draft",
      periodMinor: 49_900,
      monthlyMinor: 1_500,
      perYearMinor: 49_900 * 12 + 1_500 * 12,
      createdByName: "Sara Sales",
      sentAt: null,
      closedAt: null,
    });
    expect(p.id).toMatch(/^opr_/);
    expect(p.academyName).toBe("prp academy");
    const one = await support.operatorProposal({ id: p.id }, { authData: reader });
    expect(one.events).toHaveLength(1);
    expect(one.events[0]).toMatchObject({ status: "draft", byName: "Sara Sales" });
    const conn = (await getOrm()).em.fork().getConnection();
    const trail = await conn.execute(
      `SELECT action, body FROM operator_tenant_log WHERE action = 'proposal.created' AND body = ?`,
      [p.id],
    );
    expect(trail).toHaveLength(1);
  });

  it("the same idempotency key writes once", async () => {
    const key = idem();
    const a = await create(seller, { idempotencyKey: key });
    const b = await create(seller, { idempotencyKey: key });
    expect(b.id).toBe(a.id);
  });

  it("only roster billing writes; every operator reads; a member gets not_found", async () => {
    expect(await outcome(create(reader))).toBe("not_found/support_not_found");
    expect(await outcome(create(owner))).toMatch(/^not_found\//);
    expect(await outcome(support.operatorProposals({}, { authData: owner }))).toMatch(
      /^not_found\//,
    );
    const list = await support.operatorProposals({}, { authData: reader });
    expect(list.items.length).toBeGreaterThan(0);
  });

  it("refuses bad terms, personal data and an unknown academy", async () => {
    // `plan` is the OpsProposalPlanWire union, so Encore's request validation refuses an unknown plan before the
    // handler runs: invalid_argument with no stable code. The rule's own refusal of it is in proposal-rule.test.ts.
    expect(await outcome(create(seller, { plan: "platinum" }))).toBe("invalid_argument/-");
    expect(await outcome(create(seller, { validUntil: inDays(-1) }))).toBe(
      "invalid_argument/support_proposal_invalid",
    );
    expect(await outcome(create(seller, { note: "Call reem@example.com" }))).toBe(
      "invalid_argument/support_proposal_personal_data",
    );
    expect(await outcome(create(seller, { tenantId: "ten_nope" }))).toBe(
      "not_found/support_academy_not_found",
    );
  });

  it("moves draft -> sent -> declined, then refuses more; the list filters open and closed", async () => {
    const p = await create(seller);
    const move = (
      status: Parameters<typeof support.moveOperatorProposal>[0]["status"],
      note?: string,
    ) =>
      support.moveOperatorProposal(
        {
          idempotencyKey: idem(),
          id: p.id,
          status,
          ...(note ? { note } : {}),
        },
        { authData: seller },
      );
    expect(await outcome(move("accepted"))).toBe(
      "failed_precondition/support_proposal_move_not_allowed",
    );
    const sent = await move("sent");
    expect(sent.status).toBe("sent");
    expect(sent.sentAt).not.toBeNull();
    const open = await support.operatorProposals({ state: "open" }, { authData: reader });
    expect(open.items.some((x) => x.id === p.id)).toBe(true);
    const declined = await move("declined", "Waiting for next season");
    expect(declined).toMatchObject({ status: "declined" });
    expect(declined.closedAt).not.toBeNull();
    expect(await outcome(move("withdrawn"))).toBe(
      "failed_precondition/support_proposal_move_not_allowed",
    );
    const closed = await support.operatorProposals({ state: "closed" }, { authData: reader });
    expect(closed.items.some((x) => x.id === p.id)).toBe(true);
    const one = await support.operatorProposal({ id: p.id }, { authData: reader });
    expect(one.events.map((e) => e.status)).toEqual(["draft", "sent", "declined"]);
    expect(one.events[2]?.note).toBe("Waiting for next season");
    const conn = (await getOrm()).em.fork().getConnection();
    const trail = await conn.execute<{ action: string }[]>(
      `SELECT action FROM operator_tenant_log WHERE body = ? ORDER BY created_at`,
      [p.id],
    );
    expect(trail.map((r) => r.action)).toEqual([
      "proposal.created",
      "proposal.sent",
      "proposal.declined",
    ]);
  });

  it("a malformed or unknown id is not_found", async () => {
    expect(await outcome(support.operatorProposal({ id: "opr_nope" }, { authData: reader }))).toBe(
      "not_found/support_proposal_not_found",
    );
    expect(await outcome(support.operatorProposal({ id: "inc_nope" }, { authData: reader }))).toBe(
      "not_found/support_proposal_not_found",
    );
  });

  it("the history is append-only in the database", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await expect(conn.execute(`UPDATE ops_proposal_events SET note = 'rewritten'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(conn.execute(`DELETE FROM ops_proposal_events`)).rejects.toThrow(/append-only/);
  });
});
