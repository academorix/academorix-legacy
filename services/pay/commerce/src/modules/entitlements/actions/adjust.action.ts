import {
  addDaysIso,
  checkUnitAdjustment,
  checkUnitException,
  reverseEntries,
  unitMoves,
  type UnitEntry,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { InvoiceRow } from "../../../database/entities/entities";
import { tenantRoot, userActor, writeOp, type Tx } from "../../commerce/services/op.service";
import { bookingPolicySettings } from "../../settings/listeners/settings-read.listener";
import { me, read, staff } from "../../commerce/services/shared.service";
import { grantCredit } from "../../commerce/functions/wallet.function";
import { lockAthleteUnits } from "../listeners/consumption.listener";
import { deferredLiability, settleLot } from "../functions/deferred.function";
import { payerOfAthlete } from "./extras.action";
import { grantUnits, postUnits, policyInEffect } from "../services/units.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.19 — what an administrator can do to an athlete's session units, always with a reason
 * and always in the audit log (AC-11).
 *
 *   POST /commerce/admin/entitlements/adjust     entitlements.adjust
 *       units > 0: a new `adjustment` lot (txn kind `adjust`); units < 0: available units are taken
 *       back, soonest-expiring lot first (a paid pack's share of deferred revenue is released as
 *       breakage). Available never goes below zero.
 *   POST /commerce/admin/entitlements/exception  entitlements.exception
 *       a lot of free sessions past what was paid for (`exception` lot, txn kind `exception`).
 *       A waiver may also credit an invoice: `creditInvoiceId` + `creditMinor` puts that money
 *       on the payer's wallet (needs wallet.adjust too; never more than the invoice total).
 *
 * Both are idempotent on the Idempotency-Key, take the athlete's unit lock, and name the athlete by
 * id only. The reason is stored on the unit txn / lot and mirrored to the audit log.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface AdjustEntitlementRequest extends Idem {
  athleteId: string;
  /** > 0 adds a lot, < 0 removes available units. */
  units: number;
  reason: string;
  /** For an added lot: days it stays valid (default: the academy's credit expiry). */
  validDays?: number;
}

export interface GrantExceptionRequest extends Idem {
  athleteId: string;
  units: number;
  reason: string;
  validDays?: number;
  /** A waiver that gives money back on an invoice (wallet credit); both fields or neither. */
  creditInvoiceId?: string | null;
  creditMinor?: number | null;
}

export interface EntitlementChangeWire {
  athleteId: string;
  kind: "adjust" | "exception";
  units: number;
  /** The lot created (positive adjust, exception); null when units were removed. */
  grantId: string | null;
  /** Units still available to the athlete after the change. */
  availableAfter: number;
  /** Wallet credit posted for a waiver, minor units; 0 when none. */
  creditedMinor: number;
}

interface Lot {
  id: string;
  available: number;
  source: string;
}

/** The athlete's lots with available units, soonest-expiring first (no expiry last). */
async function availableLots(tx: Tx, athleteUuid: string): Promise<Lot[]> {
  return (
    await tx.em.execute<{ id: string; available: string; source: string }[]>(
      `SELECT g.id::text AS id, g.source,
              COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                         WHERE e.tenant_id = g.tenant_id AND e.grant_id = g.id
                           AND e.bucket = 'available'), 0)::text AS available
         FROM entitlement_grants g
        WHERE g.tenant_id = ${T} AND g.athlete_id = ?
        ORDER BY g.expires_on NULLS LAST, g.granted_at, g.id`,
      [athleteUuid],
    )
  )
    .map((r) => ({ id: r.id, available: Number(r.available), source: r.source }))
    .filter((l) => l.available > 0);
}

const sum = (lots: readonly Lot[]) => lots.reduce((s, l) => s + l.available, 0);

async function validDaysOf(tx: Tx, requested: number | undefined): Promise<number> {
  if (requested !== undefined) return requested;
  const p =
    (await policyInEffect(tx.em, tx.today))?.policy ?? (await bookingPolicySettings(tx.tenantID));
  return p.creditExpiryDays;
}

async function addLot(
  tx: Tx,
  athleteUuid: string,
  units: number,
  source: "adjustment" | "exception",
  reason: string,
  validDays: number,
): Promise<string> {
  const payer = await payerOfAthlete(tx, athleteUuid);
  if (!payer)
    throw coded.failedPrecondition(
      "commerce_no_payer_is_known_for_this_athlete",
      "No payer is known for this athlete yet; link a guardian before giving sessions",
    );
  const r = await grantUnits(tx, {
    key: `${source}:${tx.key}`,
    source,
    txnKind: source === "adjustment" ? "adjust" : "exception",
    athleteUuid,
    payerUuid: payer,
    units,
    validFrom: tx.today,
    expiresOn: addDaysIso(tx.today, validDays - 1),
    reason,
  });
  return r.grantUuid ?? "";
}

/** `POST /commerce/admin/entitlements/adjust` — entitlements.adjust. */
export const adjustEntitlement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/entitlements/adjust",
    tags: ["financial"],
  },
  async (req: AdjustEntitlementRequest): Promise<EntitlementChangeWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.adjust");
      const athlete = fromPublicId("athlete", req.athleteId);
      const reason = req.reason?.trim() ?? "";
      return writeOp(
        userActor(a),
        { op: "adjustEntitlement", key: req.idempotencyKey, request: req },
        async (tx) => {
          await lockAthleteUnits(tx, athlete);
          const lots = await availableLots(tx, athlete);
          const problem = checkUnitAdjustment({
            units: req.units,
            reason,
            availableUnits: sum(lots),
          });
          if (problem) throw coded.invalidArgument("commerce_adjust_invalid_input", problem);
          let grantUuid: string | null = null;
          if (req.units > 0) {
            const days = await validDaysOf(tx, req.validDays);
            const valid = checkUnitException({ units: req.units, reason, validDays: days });
            if (valid) throw coded.invalidArgument("commerce_adjust_invalid_input", valid);
            grantUuid = await addLot(tx, athlete, req.units, "adjustment", reason, days);
          } else {
            let left = -req.units;
            let n = 0;
            for (const lot of lots) {
              if (left === 0) break;
              const take = Math.min(left, lot.available);
              const entries: UnitEntry[] = reverseEntries(unitMoves.grant(lot.id, take));
              await postUnits(tx, {
                kind: "adjust",
                key: `adjust:${tx.key}:${n++}`,
                athleteUuid: athlete,
                entries,
                reason,
              });
              // A paid pack's share of the money is no longer owed in sessions: release it.
              await settleLot(tx, {
                grantUuid: lot.id,
                units: take,
                kind: "deferred_breakage",
                key: `breakage:adjust:${tx.key}:${lot.id}`,
              });
              left -= take;
            }
          }
          await tx.audit({
            action: "entitlement.adjusted",
            scopePath: await tenantRoot(tx),
            target: { type: "session_units", id: req.athleteId, athleteId: req.athleteId },
            changes: [{ field: "units", after: req.units, class: "public" }],
            reason,
          });
          return {
            athleteId: req.athleteId,
            kind: "adjust" as const,
            units: req.units,
            grantId: grantUuid ? toPublicId("entitlementGrant", grantUuid) : null,
            availableAfter: sum(await availableLots(tx, athlete)),
            creditedMinor: 0,
          };
        },
      );
    }),
);

/** `POST /commerce/admin/entitlements/exception` — entitlements.exception (owner / admin). */
export const grantException = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/entitlements/exception",
    tags: ["financial"],
  },
  async (req: GrantExceptionRequest): Promise<EntitlementChangeWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.exception");
      const athlete = fromPublicId("athlete", req.athleteId);
      const reason = req.reason?.trim() ?? "";
      const credit = req.creditMinor ?? null;
      if ((credit === null) !== !req.creditInvoiceId)
        throw coded.invalidArgument(
          "commerce_give_both_invoice_and_amount_to_credit",
          "Give both the invoice and the amount to credit, or neither",
        );
      if (credit !== null) {
        staff(a, "wallet.adjust");
        if (!Number.isSafeInteger(credit) || credit <= 0)
          throw coded.invalidArgument(
            "commerce_credit_is_whole_minor_units_above_zero",
            "The credit is whole minor units above zero",
          );
      }
      if (req.creditInvoiceId) fromPublicId("invoice", req.creditInvoiceId);
      return writeOp(
        userActor(a),
        { op: "grantException", key: req.idempotencyKey, request: req },
        async (tx) => {
          await lockAthleteUnits(tx, athlete);
          const days = await validDaysOf(tx, req.validDays);
          const problem = checkUnitException({ units: req.units, reason, validDays: days });
          if (problem) throw coded.invalidArgument("commerce_adjust_invalid_input", problem);
          let credited = 0;
          if (credit !== null && req.creditInvoiceId) {
            const inv = await tx.em.findOne(
              InvoiceRow,
              { id: req.creditInvoiceId as never },
              { filters: { scope: false } },
            );
            if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
            if (inv.status === "void")
              throw coded.failedPrecondition(
                "commerce_this_invoice_is_void_there_is_nothing",
                "This invoice is void; there is nothing to credit",
              );
            if (credit > inv.totalMinor)
              throw coded.failedPrecondition(
                "commerce_credit_is_more_than_invoice_total",
                "The credit is more than the invoice total",
              );
            await grantCredit(tx, {
              payerUserId: inv.payerUserId,
              amountMinor: credit,
              currency: inv.currency,
              source: "manual_adjustment",
              reason: `Waiver on ${inv.number}: ${reason}`,
              expiresOn: null,
            });
            credited = credit;
          }
          const grantUuid = await addLot(tx, athlete, req.units, "exception", reason, days);
          await tx.audit({
            action: "entitlement.exception_granted",
            scopePath: await tenantRoot(tx),
            target: { type: "session_units", id: req.athleteId, athleteId: req.athleteId },
            changes: [
              { field: "units", after: req.units, class: "public" },
              ...(credited
                ? [{ field: "creditedMinor", after: credited, class: "public" as const }]
                : []),
            ],
            reason,
          });
          return {
            athleteId: req.athleteId,
            kind: "exception" as const,
            units: req.units,
            grantId: toPublicId("entitlementGrant", grantUuid),
            availableAfter: sum(await availableLots(tx, athlete)),
            creditedMinor: credited,
          };
        },
      );
    }),
);

/** `GET /commerce/admin/entitlements/deferred` — entitlements.view: the liability still deferred. */
export const deferredRevenueSummary = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/entitlements/deferred",
  },
  async (): Promise<{ liabilities: { currency: string; minor: number }[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.view");
      return read(a, async (em) => ({ liabilities: await deferredLiability({ em }) }));
    }),
);
