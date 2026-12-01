import { fromPublicId } from "@academorix/db";
import { APIError, ErrCode } from "encore.dev/api";
import { settings } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import { invoiceDueMinor, issueInvoice } from "../../billing/functions/billing.function";
import { InvoiceRow } from "../../../database/entities/entities";
import { resolveIssuer } from "./issuer.service";
import { lateFeeMinor, policyFrom, type LateFeePolicy } from "../functions/late-fee-rules.function";
import { systemActor, writeOp, type Actor } from "./op.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { walkInPayerOf } from "../actions/walk-in.action";

/*
 * Late fee (settings audit 2026-10-18, slice 3). `invoicing.lateFee.*` is read at the invoice's
 * branch. Once an open invoice is more than `graceDays` past its due date, ONE new invoice is
 * issued to the same payer for the fee: the overdue invoice is never changed or renumbered, the
 * fee invoice takes the normal path (number, ledger posting, "invoice issued" notification, pay
 * link). `late_fees` (PK tenant, invoice) is the once-only guard, written in the same transaction.
 *
 * shortcut: the fee is a net amount and takes the issuer's VAT like any line; a fee invoice is
 * never itself charged a fee. Confirm the VAT treatment with finance before the pilot.
 */

async function policyAt(actor: Actor, scopeId: string): Promise<LateFeePolicy> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  const read = async (scope: string) =>
    (await settings.effectiveInternal({ scope }, { authData })).entries;
  try {
    return policyFrom(await read(`node:${scopeId}`));
  } catch (e) {
    // An archived branch falls back to the academy's value.
    if (e instanceof APIError && e.code === ErrCode.NotFound)
      return policyFrom(await read("tenant"));
    throw e;
  }
}

/** Charge the late fees due on `day` for one tenant; returns how many fee invoices were issued. */
export async function runLateFeesFor(tenantId: string, day: string): Promise<number> {
  const actor = systemActor(tenantId, "Late fees");
  return writeOp(
    actor,
    { op: "lateFees", key: `late-fees:${day}:${tenantId}`, request: { day } },
    async (tx) => {
      const { em } = tx;
      const s = await loadSettings(em);
      const walkIn = await walkInPayerOf(em);
      const feeIds = new Set(
        (
          await em.execute<{ id: string }[]>(
            `SELECT fee_invoice_id::text AS id FROM late_fees WHERE fee_invoice_id IS NOT NULL`,
          )
        ).map((r) => r.id),
      );
      const policies = new Map<string, LateFeePolicy>();
      let n = 0;
      const open = await em.find(InvoiceRow, {
        status: { $in: ["issued", "partially_paid", "overdue"] },
        dueOn: { $lt: day },
      });
      for (const inv of open) {
        if (inv.payerUserId === walkIn || feeIds.has(fromPublicId("invoice", inv.id))) continue;
        let policy = policies.get(inv.scopeId);
        if (!policy) policies.set(inv.scopeId, (policy = await policyAt(actor, inv.scopeId)));
        if (policy.mode === "off") continue;
        const due = await invoiceDueMinor(em, inv);
        const fee = lateFeeMinor(policy, inv.dueOn, due, day);
        if (fee === 0) continue;
        const taken = await em.execute<{ n: number }[]>(
          `INSERT INTO late_fees (tenant_id, invoice_id, amount_minor, charged_on)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?::date)
           ON CONFLICT DO NOTHING RETURNING 1 AS n`,
          [fromPublicId("invoice", inv.id), fee, day],
        );
        if (taken.length === 0) continue;
        const issuer = await resolveIssuer(actor, inv.scopeId, inv.currency);
        const feeInv = await issueInvoice(tx, {
          issuer,
          scopeId: inv.scopeId,
          payerUserId: inv.payerUserId,
          athleteId: inv.athleteId ?? null,
          membershipId: null,
          orderId: null,
          settings: s,
          currency: inv.currency,
          lines: [
            {
              description: `Late fee · invoice ${inv.number}`,
              quantity: 1,
              unitMinor: fee,
              discountMinor: 0,
            },
          ],
        });
        await em.execute(`UPDATE late_fees SET fee_invoice_id = ? WHERE invoice_id = ?`, [
          fromPublicId("invoice", feeInv.id),
          fromPublicId("invoice", inv.id),
        ]);
        await tx.audit({
          action: "invoice.late_fee_charged",
          scopePath: inv.scopePath,
          target: { type: "invoice", id: inv.id, label: inv.number, athleteId: inv.athleteId },
          changes: [
            { field: "lateFee", after: fee, class: "public" },
            { field: "feeInvoice", after: feeInv.number, class: "public" },
          ],
          dedupeKey: `invoice.late_fee:${inv.id}`,
        });
        n++;
      }
      return n;
    },
  );
}
