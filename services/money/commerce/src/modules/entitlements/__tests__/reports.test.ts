import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { linkFamily } from "../../../../../../academy/people/src/__tests__/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import type { FundingQuoteRequest } from "../actions/funding";

/*
 * Spec 058 E.41: session reports — utilisation and earned revenue per group from the session
 * facts kept on each funding, the unused-units roll-forward valued at the lot's list price, the
 * per-session reconciliation rows, the permission, and tenant isolation.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let W: World;
let other: World;
let packProduct = "";

const session = (kind: string): FundingQuoteRequest["session"] => {
  const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  return {
    sessionId: newPublicId("event"),
    kind,
    scopePath: W.dubai.path,
    startsAt,
    date: startsAt.slice(0, 10),
  };
};

beforeAll(async () => {
  W = await makeWorld("rpt");
  await linkFamily(W.tenantId, W.family.userID, [W.athleteId, W.athlete2Id]);
  other = await makeWorld("rpt2");
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "payg.unpaid", value: "permit" },
    { authData: W.owner },
  );
  const rate = await commerce.createPaygRate(
    { idempotencyKey: idem(), name: "Drop-in" },
    { authData: W.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: rate.id,
      effectiveFrom: today(),
      priceMinor: 10_000,
      currency: "AED",
    },
    { authData: W.owner },
  );
  packProduct = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "2-session pack",
        description: "Two sessions",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 2,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: packProduct,
      effectiveFrom: today(),
      priceMinor: 20_000,
      currency: "AED",
      terms: { credits: 2 },
    },
    { authData: W.owner },
  );
});

describe("E.41 session reports", () => {
  it("counts utilisation and earned revenue per programme and kind", async () => {
    const a = newPublicId("sessionBooking");
    const b = newPublicId("sessionBooking");
    for (const [id, kind] of [
      [a, "training"],
      [b, "match"],
    ] as const)
      await commerce.reserveFunding(
        {
          bookingId: id,
          athleteId: W.athleteId,
          payerUserId: W.family.userID,
          session: session(kind),
          paygAuthorized: true,
        },
        { authData: W.family },
      );
    // The training session was attended.
    await withTenant(await getOrm(), W.owner, (em) =>
      em.execute(
        `UPDATE booking_fundings SET status = 'consumed' WHERE tenant_id = ${T} AND booking_id = ?`,
        [fromPublicId("sessionBooking", a)],
      ),
    );
    const byProgramme = await commerce.sessionReport(
      { from: today(), to: inDays(7), by: "programme" },
      { authData: W.finance },
    );
    const row = byProgramme.rows.find((r) => r.key === W.dubai.path)!;
    expect(row).toMatchObject({ bookings: 2, attended: 1, open: 1, unitsUsed: 0 });
    expect(row.earned).toEqual([{ currency: "AED", amountMinor: 10_000 }]);
    expect(byProgramme.sessions).toHaveLength(2);
    expect(byProgramme.sessions[0]).toMatchObject({ source: "payg", amountMinor: 10_000 });

    const byKind = await commerce.sessionReport(
      { from: today(), to: inDays(7), by: "kind" },
      { authData: W.finance },
    );
    expect(byKind.rows.map((r) => [r.key, r.attended]).sort()).toEqual([
      ["match", 0],
      ["training", 1],
    ]);
  });

  it("rolls the unused-units liability forward at the lot's list price", async () => {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: packProduct, quantity: 1, athleteId: W.athlete2Id }],
        submit: true,
      },
      { authData: W.owner },
    );
    await commerce.recordInvoicePayment(
      {
        id: o.invoice!.id,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: o.total.amountMinor,
        reference: "RCPT-RPT",
      },
      { authData: W.finance },
    );
    const r = await commerce.sessionReport({ from: today(), to: today() }, { authData: W.finance });
    const aed = r.rollForward.find((x) => x.currency === "AED")!;
    expect(aed).toMatchObject({
      openingUnits: 0,
      grantedUnits: 2,
      closingUnits: 2,
      grantedMinor: 20_000,
      closingMinor: 20_000,
    });
  });

  it("is finance's, and another academy sees none of it", async () => {
    await expect(
      commerce.sessionReport({ from: today(), to: inDays(7) }, { authData: W.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.sessionReport({ from: inDays(7), to: today() }, { authData: W.finance }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const theirs = await commerce.sessionReport(
      { from: today(), to: inDays(7) },
      { authData: other.finance },
    );
    expect(theirs.rows).toEqual([]);
    expect(theirs.sessions).toEqual([]);
  });

  it("E.41 the CSV export: each part, one audit line with the row count only, and reports.export is needed", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const win = { from: today(), to: inDays(7) };
      for (const part of ["utilisation", "rollforward", "sessions"] as const) {
        const out = await commerce.sessionReportCsvExport({ ...win, part }, { authData: W.owner });
        expect(out.filename).toBe(`session-report-${part}-${win.from}-to-${win.to}.csv`);
        expect(out.csv.endsWith("\r\n")).toBe(true);
        expect(out.csv.split("\r\n")[0]).toMatch(/\S/); // a header line
        expect(out.rows).toBe(out.csv.split("\r\n").length - 2);
      }
      const exported = audit.mock.calls
        .map((c) => c[0])
        .filter((m) => m.action === "report.exported");
      expect(exported).toHaveLength(3);
      // counts only: the change is the row count; the target is the report's part, never a row
      expect(exported[0]!.changes).toEqual([
        { field: "rows", after: expect.any(Number), class: "internal" },
      ]);
      expect(exported.map((m) => m.target.id)).toEqual([
        "session-report-utilisation",
        "session-report-rollforward",
        "session-report-sessions",
      ]);
    } finally {
      audit.mockRestore();
    }
    // a family member is refused; so is a part nobody knows
    await expect(
      commerce.sessionReportCsvExport({ ...win0(), part: "sessions" }, { authData: W.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.sessionReportCsvExport({ ...win0(), part: "everything" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

const win0 = () => ({ from: today(), to: inDays(7) });
