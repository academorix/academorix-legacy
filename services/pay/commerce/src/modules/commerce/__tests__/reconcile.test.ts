import { withGlobal, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { compareBalances, reconcileTenant, unmatchedPayouts } from "../services/reconcile.service";
import { fakeStripeState, signStripePayload, type ConnectPayout } from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook.action";

/*
 * Row 2.46 — Stripe ↔ ledger reconciliation (reconcile.ts) against the fake provider, whose
 * balance and payouts a test sets per connected account: zero drift, a refund made in the Stripe
 * Dashboard that the ledger never saw, and a payout that failed after the ledger booked it paid.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

const payout = (id: string, amountMinor: number, status: string): ConnectPayout => ({
  id,
  amountMinor,
  currency: "AED",
  status,
  arrivalDate: "2026-10-18",
  createdAt: new Date().toISOString(),
});

describe("compareBalances / unmatchedPayouts", () => {
  it("compares available + pending with ledger cash minus payouts in transit, per currency", () => {
    expect(
      compareBalances(
        [{ currency: "AED", availableMinor: 7_000, pendingMinor: 1_000 }],
        new Map([
          ["AED", 10_000],
          ["SAR", 500],
        ]),
        [payout("po_1", 2_000, "in_transit"), payout("po_2", 9_999, "paid")],
      ),
    ).toEqual([
      { currency: "AED", stripeMinor: 8_000, ledgerMinor: 8_000, driftMinor: 0 },
      { currency: "SAR", stripeMinor: 0, ledgerMinor: 500, driftMinor: -500 },
    ]);
  });

  it("flags a paid payout never booked and a failed one booked but not reversed", () => {
    const booked = new Set([
      "payout:po_ok",
      "payout:po_back",
      "payout:po_rev",
      "payout_failed:po_rev",
    ]);
    expect(
      unmatchedPayouts(
        [
          payout("po_ok", 1, "paid"),
          payout("po_missing", 1, "paid"),
          payout("po_back", 1, "failed"),
          payout("po_rev", 1, "failed"),
          payout("po_never", 1, "failed"),
          payout("po_wait", 1, "in_transit"),
        ],
        booked,
      ),
    ).toEqual(["po_missing", "po_back"]);
  });
});

describe("reconcileTenant (fake Stripe)", () => {
  let W: World;
  let other: World;
  let ref = "";

  const signed = (o: Record<string, unknown>) => {
    const body = JSON.stringify({ id: `evt_${randomBytes(8).toString("hex")}`, ...o });
    return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
  };
  const runs = async (w: World) =>
    withTenant(await getOrm(), w.owner, (em) =>
      em.execute<{ day: string; drift: string; refs: string[] }[]>(
        `SELECT day::text AS day, drift_minor::text AS drift, unmatched_refs AS refs
           FROM reconciliation_runs ORDER BY created_at`,
      ),
    );

  beforeAll(async () => {
    W = await makeWorld("rcn");
    other = await makeWorld("rco");
    await commerce.startConnectOnboarding(
      {
        idempotencyKey: idem(),
        returnUrl: "https://app.academorix.test/settings/payments?connect=done",
        refreshUrl: "https://app.academorix.test/settings/payments?connect=retry",
      },
      { authData: W.owner },
    );
    const rows = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ account_ref: string }[]>(`SELECT account_ref FROM connect_accounts`),
    );
    ref = rows[0]!.account_ref;
    // 20.00 paid out and booked: the ledger's cash is −20.00 until money comes in; enough to
    // reconcile against (the comparison is all we test here).
    const booked = await signed({
      type: "payout.paid",
      account: ref,
      data: { object: { id: "po_rcn_paid", object: "payout", amount: 2_000, currency: "aed" } },
    });
    if (!("outcome" in booked) || booked.outcome !== "applied")
      throw new Error(`payout not booked: ${JSON.stringify(booked)}`);
  });

  it("zero drift: Stripe agrees with the ledger; the wallet shows when it last ran", async () => {
    fakeStripeState.balances.set(ref, [
      { currency: "AED", availableMinor: -2_000, pendingMinor: 0 },
    ]);
    fakeStripeState.payouts.set(ref, [payout("po_rcn_paid", 2_000, "paid")]);
    const r = await reconcileTenant(W.tenantId, "2026-10-10");
    expect(r.lines).toEqual([
      {
        currency: "AED",
        stripeMinor: -2_000,
        ledgerMinor: -2_000,
        driftMinor: 0,
        unmatchedRefs: [],
      },
    ]);
    // A replayed run for the same day replays; no second row.
    expect(await reconcileTenant(W.tenantId, "2026-10-10")).toEqual(r);
    expect(await runs(W)).toEqual([{ day: "2026-10-10", drift: "0", refs: [] }]);
    const w = await commerce.connectBalance({ authData: W.finance });
    expect(w.balances[0]).toMatchObject({ currency: "AED", driftMinor: 0 });
    expect(w.balances[0]!.lastReconciledAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("a Dashboard refund the ledger never saw shows as negative drift", async () => {
    fakeStripeState.balances.set(ref, [
      { currency: "AED", availableMinor: -2_500, pendingMinor: 0 },
    ]);
    const r = await reconcileTenant(W.tenantId, "2026-10-11");
    expect(r.lines[0]).toMatchObject({
      stripeMinor: -2_500,
      ledgerMinor: -2_000,
      driftMinor: -500,
    });
    expect((await commerce.connectBalance({ authData: W.finance })).balances[0]).toMatchObject({
      driftMinor: -500,
    });
    // Audit 1, L6: the drift is a row staff see, not only a log line; a re-run writes it once.
    await reconcileTenant(W.tenantId, "2026-10-11");
    const alerts = (await commerce.financeAlerts({ authData: W.finance })).alerts.filter(
      (x) => x.kind === "reconciliation_drift" && x.detail.includes("2026-10-11"),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ amountMinor: -500, currency: "AED", resolvedAt: null });
  });

  it("a payout that failed after the ledger booked it paid is drift plus an unmatched po_", async () => {
    // Stripe returned the 20.00 to the balance; the ledger still has it paid out.
    fakeStripeState.balances.set(ref, [{ currency: "AED", availableMinor: 0, pendingMinor: 0 }]);
    const failed = {
      ...payout("po_rcn_paid", 2_000, "failed"),
      createdAt: new Date().toISOString(),
    };
    fakeStripeState.payouts.set(ref, [failed]);
    const r = await reconcileTenant(W.tenantId, "2026-10-12");
    expect(r.lines[0]).toMatchObject({
      stripeMinor: 0,
      ledgerMinor: -2_000,
      driftMinor: 2_000,
      unmatchedRefs: ["po_rcn_paid"],
    });
  });

  it("is tenant-isolated: another academy has no account, no runs and sees none of W's", async () => {
    expect(await reconcileTenant(other.tenantId, "2026-10-12")).toEqual({ lines: [] });
    expect(await runs(other)).toEqual([]);
    const bare = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM reconciliation_runs`),
    );
    expect(Number(bare[0]!.n)).toBe(0); // RLS fail-closed without a tenant
  });
});
