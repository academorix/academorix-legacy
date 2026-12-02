import {
  localDateIn,
  timezoneForCountry,
  VAT_REGISTRATION_THRESHOLDS,
  VAT_THRESHOLD_REMINDER_BPS,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { resolveIssuer } from "../services/issuer.service";
import { userActor } from "../services/op.service";
import { me, read, staff } from "../services/shared.service";
import { gate } from "../functions/gate.function";

/*
 * Two answers for the console's VAT reminders (owner decision 2026-11-12), for owners / admins /
 * finance only (`finance.manage`): `vatStatusNeedsConfirming` (the entity has not answered "are you
 * registered for VAT?" yet — a banner linking to the tax settings, where "Not registered yet" is a
 * valid answer) and `vatThresholdNear` (not registered, and issued invoices over the trailing 12
 * months reach 80% of the country's mandatory registration threshold — a gentle "you may need to
 * register; check with your accountant"). The server states facts and makes no legal conclusion.
 */

export interface VatStatusWire {
  entityId: string | null;
  vatStatus: "unconfirmed" | "not_registered" | "registered";
  /** `registered`: VAT applies to invoices issued on or after this day; null = always. */
  vatEffectiveFrom: string | null;
  /** True while the entity's answer is `unconfirmed`: show the "Confirm your VAT status" banner. */
  vatStatusNeedsConfirming: boolean;
  /** True when not registered and the trailing 12 months of invoices reach 80% of the threshold. */
  vatThresholdNear: boolean;
  /** The reminder's threshold (integer minor units) and what was invoiced; null where none is set. */
  threshold: { amountMinor: number; currency: string } | null;
  invoicedLast12Months: { amountMinor: number; currency: string } | null;
  /**
   * The newest invoice issued through the entity (YYYY-MM-DD). Registering from an earlier day does
   * not change issued invoices; the console shows a clear warning before a date before this one.
   */
  lastInvoiceIssuedOn: string | null;
}

/** Pure: the reminder rule, exported for tests. */
export function thresholdNear(
  status: VatStatusWire["vatStatus"],
  invoicedMinor: number,
  threshold: { amountMinor: number } | null,
): boolean {
  return (
    status === "not_registered" &&
    !!threshold &&
    invoicedMinor * 10_000 >= threshold.amountMinor * VAT_THRESHOLD_REMINDER_BPS
  );
}

/** `GET /commerce/admin/vat-status` — the caller's academy's invoicing entity (its root scope's). */
export const vatStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/vat-status" },
  async (): Promise<VatStatusWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      const root = a.grantedPaths[0]?.split(".")[0] ?? "";
      const issuer = await resolveIssuer(userActor(a), { path: root }, "AED");
      const e = issuer.entity;
      if (!e)
        return {
          entityId: null,
          vatStatus: "unconfirmed",
          vatEffectiveFrom: null,
          vatStatusNeedsConfirming: false,
          vatThresholdNear: false,
          threshold: null,
          invoicedLast12Months: null,
          lastInvoiceIssuedOn: null,
        };
      const status = (e.vatStatus ?? "unconfirmed") as VatStatusWire["vatStatus"];
      const threshold = VAT_REGISTRATION_THRESHOLDS[e.country] ?? null;
      const today = localDateIn(new Date(), timezoneForCountry(e.country));
      const since = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const sums = await read(a, async (em) => {
        const rows = await em.execute<{ s: string; last: string | null }[]>(
          `SELECT COALESCE(SUM(total_minor) FILTER (WHERE issued_on > ?::date AND status <> 'void' AND currency = ?), 0)::text AS s,
                  MAX(issued_on)::text AS last
             FROM invoices WHERE entity_id = ?`,
          [since, threshold?.currency ?? "", fromPublicId("entity", e.id)],
        );
        return { invoiced: Number(rows[0]?.s ?? 0), last: rows[0]?.last ?? null };
      });
      return {
        entityId: e.id,
        vatStatus: status,
        vatEffectiveFrom: e.vatEffectiveFrom ?? null,
        vatStatusNeedsConfirming: status === "unconfirmed",
        vatThresholdNear: thresholdNear(status, sums.invoiced, threshold),
        threshold,
        invoicedLast12Months: threshold
          ? { amountMinor: sums.invoiced, currency: threshold.currency }
          : null,
        lastInvoiceIssuedOn: sums.last,
      };
    }),
);
