import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { guard } from "../../lib/errors";
import { connectRow, statusWire } from "./api-connect";
import { getOrm } from "./orm";

/*
 * Internal, for the ops console's Payments module (ADR-0015 module 4): per academy, its Stripe
 * Connect state, the application fees Academorix took over the last 30 days and its open
 * disputes — flags, counts and amounts only: no account id beyond its last 4, no payer, no
 * bank detail. Academorix holds no academy money (direct charges, ADR 0006), so this is for
 * viewing and supporting payouts only. Each academy is read inside its own tenant context (RLS).
 * The Support Service checks the Operator Flag + second factor before calling; not exposed.
 */

export interface OpsFeeTotal {
  currency: string;
  /** Succeeded direct charges on the academy's connected account. */
  charges: number;
  chargedMinor: number;
  /** Academorix's `application_fee_amount` on them (gross: refunded fees are not netted). */
  feeMinor: number;
}

/** `ConnectStatusWire` with the requirement keys reduced to a count. */
export interface OpsConnect {
  connected: boolean;
  accountRef: string | null;
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  currentlyDueCount: number;
  state: "not_started" | "onboarding" | "restricted" | "active";
  updatedAt: string | null;
}

export interface OpsPaymentsEntry {
  tenantId: string;
  connect: OpsConnect;
  fees30d: OpsFeeTotal[];
  openDisputes: number;
  /** The earliest evidence deadline among open disputes. */
  nextEvidenceDueBy: string | null;
}

interface FeeRow {
  currency: string;
  charges: string | number;
  charged: string | number;
  fee: string | number;
}

interface DisputeRow {
  open: string | number;
  next_due: Date | string | null;
}

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

export const opsPayments = api(
  { expose: false, method: "POST", path: "/internal/ops/commerce/payments" },
  async (req: { tenantIds: string[] }): Promise<{ payments: OpsPaymentsEntry[] }> =>
    guard(async () => {
      const orm = await getOrm();
      // shortcut: one tenant context per academy (as tenancy's ops reads); a read model once >500 academies.
      const ids = req.tenantIds.slice(0, 500);
      const payments: OpsPaymentsEntry[] = [];
      for (const tenantId of ids) {
        const entry = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const { currentlyDue, ...connect } = statusWire(await connectRow(em));
          const fees = await em.execute<FeeRow[]>(
            `SELECT currency, count(*) AS charges, coalesce(sum(amount_minor), 0) AS charged,
                    coalesce(sum(application_fee_minor), 0) AS fee
               FROM payment_intents
              WHERE tenant_id = ${TENANT} AND status = 'succeeded' AND account_ref IS NOT NULL
                AND created_at >= now() - interval '30 days'
              GROUP BY currency ORDER BY currency`,
          );
          const [d] = await em.execute<DisputeRow[]>(
            `SELECT count(*) AS open, min(evidence_due_by) AS next_due
               FROM disputes WHERE tenant_id = ${TENANT} AND closed_at IS NULL`,
          );
          return {
            tenantId,
            connect: { ...connect, currentlyDueCount: currentlyDue.length },
            fees30d: fees.map((f) => ({
              currency: f.currency,
              charges: Number(f.charges),
              chargedMinor: Number(f.charged),
              feeMinor: Number(f.fee),
            })),
            openDisputes: Number(d?.open ?? 0),
            nextEvidenceDueBy: d?.next_due ? new Date(d.next_due).toISOString() : null,
          };
        }).catch((e: unknown) => {
          warn("commerce: ops payments read failed", { tenantId, error: String(e) });
          return null;
        });
        if (entry) payments.push(entry);
      }
      return { payments };
    }),
);
