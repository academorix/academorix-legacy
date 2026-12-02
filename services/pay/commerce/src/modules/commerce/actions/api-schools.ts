import { requireMaxLength } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { people } from "~encore/clients";

import { guard, coded } from "../../../../../../platform/service-kit/errors";
import { tenantRoot, userActor, writeOp } from "../services/op.service";
import { me, read, staff, type Caller } from "../services/shared.service";
import {
  addressProblem,
  isIsoDay,
  poRemaining,
  splitProblem,
  splitTotalOk,
  tidyAddress,
  windowProblem,
  type SchoolAddress,
  type SplitRow,
} from "./school-split";
import type {
  BillingAccountAthleteWire,
  BillingAccountWire,
  PurchaseOrderWire,
} from "../functions/wire.function";

/*
 * School billing accounts (ACA-783, P33 / R1-67 "Schools that pay"): the data model and admin.
 * A school that pays for several children: a billing ACCOUNT, the athletes attached to it with a
 * split rule, and PURCHASE ORDERS under it. Nothing here moves money: school invoices, split
 * charges and the purchase order drawdown are in `api-school-invoices.ts`. A purchase order's
 * drawn amount is derived from its invoices that are not void, and its limit is a hard cap.
 *
 * Tenant-wide, like `products`. Finance staff only (`finance.manage`, checked before the write).
 * The account's contact is a bare person at the school (not a user): its name, email and the tax
 * number are never audited or logged, only ids, counts and field names.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AccountRow {
  id: string;
  kind: "school";
  legal_name: string;
  tax_number: string | null;
  contact_name: string | null;
  contact_email: string | null;
  terms_days: number;
  currency: string;
  status: "active" | "archived";
  address: SchoolAddress | null;
  version: number;
  athlete_count: string | number;
  purchase_order_count: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

const ACCOUNT_SELECT = `a.id::text AS id, a.kind, a.legal_name, a.tax_number, a.contact_name,
  a.contact_email, a.terms_days, a.currency, a.status, a.address, a.version,
  (SELECT count(DISTINCT athlete_id) FROM billing_account_athletes x
    WHERE x.account_id = a.id AND x.tenant_id = ${T}) AS athlete_count,
  (SELECT count(*) FROM purchase_orders p
    WHERE p.account_id = a.id AND p.tenant_id = ${T}) AS purchase_order_count,
  a.created_at, a.updated_at`;

const accountWire = (r: AccountRow): BillingAccountWire => ({
  id: toPublicId("billingAccount", r.id),
  kind: r.kind,
  legalName: r.legal_name,
  taxNumber: r.tax_number,
  contactName: r.contact_name,
  contactEmail: r.contact_email,
  termsDays: Number(r.terms_days),
  currency: r.currency,
  status: r.status,
  address: r.address,
  version: Number(r.version),
  athleteCount: Number(r.athlete_count),
  purchaseOrderCount: Number(r.purchase_order_count),
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
});

interface AthleteLinkRow {
  athlete_id: string;
  split_kind: "percent" | "fixed_minor";
  split_value: number;
  valid_from: string;
  valid_to: string | null;
}

const LINK_SELECT = `athlete_id::text AS athlete_id, split_kind, split_value,
  valid_from::text AS valid_from, valid_to::text AS valid_to`;

const linkWire = (r: AthleteLinkRow): BillingAccountAthleteWire => ({
  athleteId: toPublicId("athlete", r.athlete_id),
  splitKind: r.split_kind,
  splitValue: Number(r.split_value),
  validFrom: r.valid_from,
  validTo: r.valid_to,
});

interface PurchaseOrderRow {
  id: string;
  account_id: string;
  number: string;
  cap_minor: string | null;
  valid_from: string;
  valid_to: string | null;
  status: "open" | "closed";
  version: number;
  drawn_minor: string;
  created_at: Date | string;
  updated_at: Date | string;
}

/** Drawn = the totals of the order's invoices that are not void (derived, never stored). */
const PO_SELECT = `p.id::text AS id, p.account_id::text AS account_id, p.number,
  p.cap_minor::text AS cap_minor, p.valid_from::text AS valid_from, p.valid_to::text AS valid_to,
  p.status, p.version,
  (SELECT COALESCE(sum(i.total_minor), 0) FROM school_invoices si
     JOIN invoices i ON i.id = si.invoice_id AND i.tenant_id = ${T}
    WHERE si.purchase_order_id = p.id AND si.tenant_id = ${T} AND i.status <> 'void')::text
    AS drawn_minor,
  p.created_at, p.updated_at`;

const poWire = (r: PurchaseOrderRow): PurchaseOrderWire => {
  const capMinor = r.cap_minor === null ? null : Number(r.cap_minor);
  const drawnMinor = Number(r.drawn_minor);
  return {
    id: toPublicId("purchaseOrder", r.id),
    accountId: toPublicId("billingAccount", r.account_id),
    number: r.number,
    capMinor,
    drawnMinor,
    remainingMinor: poRemaining({ capMinor, drawnMinor }),
    validFrom: r.valid_from,
    validTo: r.valid_to,
    status: r.status,
    version: Number(r.version),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
};

const tidy = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim();
  return s ? s : null;
};

async function loadAccount(em: EntityManager, uuid: string, lock = false): Promise<AccountRow> {
  const [row] = await em.execute<AccountRow[]>(
    `SELECT ${ACCOUNT_SELECT} FROM billing_accounts a
      WHERE a.id = ?::uuid AND a.tenant_id = ${T}${lock ? " FOR UPDATE OF a" : ""}`,
    [uuid],
  );
  if (!row) throw coded.notFound("commerce_billing_account_not_found", "billing account not found");
  return row;
}

/**
 * School billing accounts are academy-wide and hold personal data (a school's billing contact):
 * unlike invoices they carry no scope path, so the permission is required at the ACADEMY root, not
 * "anywhere the caller holds a grant": a finance manager limited to one branch cannot list or edit
 * every school (review, ACA-783). School invoices and split charges use the same gate.
 */
export function schoolStaff(a: Caller): void {
  staff(a, "finance.manage", a.grantedPaths[0]?.split(".")[0] ?? null);
}

/** What invoicing needs to know about an account (`api-school-invoices.ts`). */
export interface SchoolAccount {
  /** `bac_…` */
  id: string;
  uuid: string;
  legalName: string;
  taxNumber: string | null;
  termsDays: number;
  currency: string;
  status: "active" | "archived";
  address: SchoolAddress | null;
}

/** One account of the caller's academy (locked FOR UPDATE when `lock`), or `not_found`. */
export async function schoolAccount(
  em: EntityManager,
  uuid: string,
  lock = false,
): Promise<SchoolAccount> {
  const r = await loadAccount(em, uuid, lock);
  return {
    id: toPublicId("billingAccount", r.id),
    uuid: r.id,
    legalName: r.legal_name,
    taxNumber: r.tax_number,
    termsDays: Number(r.terms_days),
    currency: r.currency,
    status: r.status,
    address: r.address,
  };
}

/** `GET /commerce/admin/billing-accounts` — every account with its athlete and order counts. */
export const adminBillingAccounts = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/billing-accounts",
  },
  async (): Promise<{ accounts: BillingAccountWire[] }> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      return read(a, async (em) => {
        const rows = await em.execute<AccountRow[]>(
          `SELECT ${ACCOUNT_SELECT} FROM billing_accounts a
            WHERE a.tenant_id = ${T}
            ORDER BY (a.status = 'archived'), lower(a.legal_name), a.id`,
        );
        return { accounts: rows.map(accountWire) };
      });
    }),
);

interface SaveBillingAccountRequest extends Idem {
  /** Absent: create. */
  id?: string;
  /** Only `school` for now; a company or sponsor is a later migration. */
  kind?: "school";
  legalName: string;
  taxNumber?: string | null;
  /** A person at the school, not a user: personal data. */
  contactName?: string | null;
  contactEmail?: string | null;
  /** Payment terms in days, 0 to 120; absent: 30 on create, unchanged on update. */
  termsDays?: number;
  /** Three capital letters; fixed once a fixed share or a capped purchase order exists. */
  currency: string;
  /** Absent: active on create, unchanged on update. `archived` stops new athletes and orders. */
  status?: "active" | "archived";
  /**
   * The school's postal address for its invoices (a ZATCA standard invoice needs it): every part,
   * or null to clear. Absent: none on create, unchanged on update.
   */
  address?: SchoolAddress | null;
  /** An update's expected version (a stale screen answers `aborted`). */
  version?: number;
}

/** `POST /commerce/admin/billing-accounts` — create or update one account. */
export const saveBillingAccount = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/billing-accounts",
  },
  async (req: SaveBillingAccountRequest): Promise<BillingAccountWire> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const bad = (message: string) =>
        coded.invalidArgument("commerce_billing_account_input_invalid", message);
      if (req.kind !== undefined && req.kind !== "school")
        throw bad("Only school accounts can be created for now");
      const legalName = (req.legalName ?? "").trim();
      if (!legalName) throw bad("Give the school's legal name");
      requireMaxLength(legalName, 200, "legalName");
      const taxNumber = tidy(req.taxNumber);
      if (taxNumber) requireMaxLength(taxNumber, 50, "taxNumber");
      const contactName = tidy(req.contactName);
      if (contactName) requireMaxLength(contactName, 120, "contactName");
      const contactEmail = tidy(req.contactEmail)?.toLowerCase() ?? null;
      if (contactEmail && (contactEmail.length > 254 || !EMAIL.test(contactEmail)))
        throw bad("Give the billing contact's email as name@example.com, or leave it empty");
      if (
        req.termsDays !== undefined &&
        (!Number.isInteger(req.termsDays) || req.termsDays < 0 || req.termsDays > 120)
      )
        throw bad("Payment terms are a whole number of days from 0 to 120");
      const currency = (req.currency ?? "").trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) throw bad("The currency is three letters, for example AED");
      if (req.status !== undefined && req.status !== "active" && req.status !== "archived")
        throw bad("The status is active or archived");
      if (req.address) {
        const addressBad = addressProblem(req.address);
        if (addressBad) throw bad(addressBad);
      }
      const address = req.address ? tidyAddress(req.address) : null;
      const existingId = req.id ?? null;
      const existingUuid = existingId ? fromPublicId("billingAccount", existingId) : null;

      return writeOp(
        userActor(a),
        { op: "saveBillingAccount", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { em } = tx;
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          const nowIso = tx.now;
          let uuid: string;
          let publicId: string;
          const changed: string[] = [];

          if (existingUuid) {
            const current = await loadAccount(em, existingUuid, true);
            if (req.version !== undefined && Number(current.version) !== req.version)
              throw coded.aborted(
                "commerce_billing_account_version_conflict",
                "This account was changed by someone else. Reload it and try again",
              );
            if (currency !== current.currency) {
              const [held] = await em.execute<{ n: string }[]>(
                `SELECT (
                   (SELECT count(*) FROM billing_account_athletes
                     WHERE account_id = ?::uuid AND tenant_id = ${T} AND split_kind = 'fixed_minor')
                 + (SELECT count(*) FROM purchase_orders
                     WHERE account_id = ?::uuid AND tenant_id = ${T} AND cap_minor IS NOT NULL)
                 )::text AS n`,
                [existingUuid, existingUuid],
              );
              if (Number(held?.n ?? 0) > 0)
                throw bad(
                  "The currency cannot change while the account has a fixed share or a purchase order limit. Remove them first",
                );
            }
            const next = {
              legalName,
              // Absent means unchanged; an empty string or null clears (personal data is never
              // wiped by a client that simply leaves the field out).
              taxNumber: req.taxNumber === undefined ? current.tax_number : taxNumber,
              contactName: req.contactName === undefined ? current.contact_name : contactName,
              contactEmail: req.contactEmail === undefined ? current.contact_email : contactEmail,
              termsDays: req.termsDays ?? Number(current.terms_days),
              currency,
              status: req.status ?? current.status,
              address: req.address === undefined ? current.address : address,
            };
            if (next.legalName !== current.legal_name) changed.push("legalName");
            if (next.taxNumber !== current.tax_number) changed.push("taxNumber");
            if (next.contactName !== current.contact_name) changed.push("contactName");
            if (next.contactEmail !== current.contact_email) changed.push("contactEmail");
            if (next.termsDays !== Number(current.terms_days)) changed.push("termsDays");
            if (next.currency !== current.currency) changed.push("currency");
            if (next.status !== current.status) changed.push("status");
            if (JSON.stringify(next.address) !== JSON.stringify(current.address))
              changed.push("address");
            uuid = existingUuid;
            publicId = existingId ?? toPublicId("billingAccount", existingUuid);
            await em.execute(
              `UPDATE billing_accounts
                  SET legal_name = ?, tax_number = ?, contact_name = ?, contact_email = ?,
                      terms_days = ?, currency = ?, status = ?, address = ?::jsonb,
                      version = version + 1, updated_at = ?
                WHERE id = ?::uuid AND tenant_id = ${T}`,
              [
                next.legalName,
                next.taxNumber,
                next.contactName,
                next.contactEmail,
                next.termsDays,
                next.currency,
                next.status,
                next.address === null ? null : JSON.stringify(next.address),
                nowIso,
                uuid,
              ],
            );
          } else {
            publicId = newPublicId("billingAccount");
            uuid = fromPublicId("billingAccount", publicId);
            await em.execute(
              `INSERT INTO billing_accounts
                 (id, tenant_id, kind, legal_name, tax_number, contact_name, contact_email,
                  terms_days, currency, status, address, version, created_at, updated_at)
               VALUES (?::uuid, ?::uuid, 'school', ?, ?, ?, ?, ?, ?, ?, ?::jsonb, 1, ?, ?)`,
              [
                uuid,
                tenantUuid,
                legalName,
                taxNumber,
                contactName,
                contactEmail,
                req.termsDays ?? 30,
                currency,
                req.status ?? "active",
                address === null ? null : JSON.stringify(address),
                nowIso,
                nowIso,
              ],
            );
          }

          const saved = await loadAccount(em, uuid);
          // Ids, field names and a flag only: never the legal name, contact or tax number.
          await tx.audit({
            action: "billing_account.saved",
            scopePath: await tenantRoot(tx),
            target: { type: "billing_account", id: publicId },
            changes: [
              { field: "created", after: !existingUuid, class: "public" },
              ...(existingUuid
                ? [{ field: "changedFields", after: changed.join(","), class: "public" as const }]
                : []),
            ],
          });
          return accountWire(saved);
        },
      );
    }),
);

/** `GET /commerce/admin/billing-accounts/:id/athletes` — the athletes on an account, with shares. */
export const billingAccountAthletes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/billing-accounts/:id/athletes",
  },
  async (req: { id: string }): Promise<{ athletes: BillingAccountAthleteWire[] }> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const uuid = fromPublicId("billingAccount", req.id);
      return read(a, async (em) => {
        await loadAccount(em, uuid);
        const rows = await em.execute<AthleteLinkRow[]>(
          `SELECT ${LINK_SELECT} FROM billing_account_athletes
            WHERE account_id = ?::uuid AND tenant_id = ${T}
            ORDER BY athlete_id, valid_from`,
          [uuid],
        );
        return { athletes: rows.map(linkWire) };
      });
    }),
);

interface AttachAthleteRequest extends Idem {
  /** The account (path). */
  id: string;
  athleteId: string;
  /** `percent`: a whole percent 1 to 100; `fixed_minor`: an integer in minor units. */
  splitKind: "percent" | "fixed_minor";
  splitValue: number;
  /** First day the share applies, `YYYY-MM-DD`. */
  validFrom: string;
  /** Last day (inclusive); absent or null: open ended. */
  validTo?: string | null;
}

/**
 * `POST /commerce/admin/billing-accounts/:id/athletes` — attach an athlete with a share, or change
 * the share that starts on the same day. The percent shares valid on one day across all of an
 * athlete's accounts may not exceed 100.
 */
export const attachBillingAccountAthlete = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/billing-accounts/:id/athletes",
  },
  async (req: AttachAthleteRequest): Promise<BillingAccountAthleteWire> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const accountUuid = fromPublicId("billingAccount", req.id);
      const athleteUuid = fromPublicId("athlete", req.athleteId);
      const splitBad = splitProblem(req.splitKind, req.splitValue);
      if (splitBad) throw coded.invalidArgument("commerce_billing_account_split_invalid", splitBad);
      const validTo = req.validTo ?? null;
      const windowBad = windowProblem(req.validFrom, validTo);
      if (windowBad)
        throw coded.invalidArgument("commerce_billing_account_input_invalid", windowBad);
      // The athlete must be one of this academy's (people answers under the caller's tenant).
      const found = await people.athleteSummaries({ ids: [req.athleteId] });
      if (!found.athletes.some((x) => x.id === req.athleteId))
        throw coded.notFound(
          "commerce_billing_account_athlete_unknown",
          "That athlete is not in your academy. Reload the list and choose again",
        );

      return writeOp(
        userActor(a),
        { op: "attachBillingAccountAthlete", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { em } = tx;
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          // One writer per athlete, so two attaches cannot both pass the 100 percent check.
          await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|school-split|${athleteUuid}`,
          ]);
          const account = await loadAccount(em, accountUuid, true);
          if (account.status === "archived")
            throw coded.failedPrecondition(
              "commerce_billing_account_archived",
              "This account is archived. Make it active before attaching athletes",
            );
          const others = await em.execute<
            {
              split_kind: "percent" | "fixed_minor";
              split_value: number;
              vf: string;
              vt: string | null;
            }[]
          >(
            `SELECT split_kind, split_value, valid_from::text AS vf, valid_to::text AS vt
               FROM billing_account_athletes
              WHERE tenant_id = ${T} AND athlete_id = ?::uuid
                AND NOT (account_id = ?::uuid AND valid_from = ?::date)`,
            [athleteUuid, accountUuid, req.validFrom],
          );
          const existing: SplitRow[] = others.map((r) => ({
            splitKind: r.split_kind,
            splitValue: Number(r.split_value),
            validFrom: r.vf,
            validTo: r.vt,
          }));
          if (
            !splitTotalOk(existing, {
              splitKind: req.splitKind,
              splitValue: req.splitValue,
              validFrom: req.validFrom,
              validTo,
            })
          )
            throw coded.invalidArgument(
              "commerce_billing_account_split_over_100",
              "This athlete's shares across accounts would add up to more than 100 percent on some day. Lower a share or end another one first",
            );

          const [before] = await em.execute<{ n: string }[]>(
            `SELECT count(*)::text AS n FROM billing_account_athletes
              WHERE account_id = ?::uuid AND athlete_id = ?::uuid AND valid_from = ?::date
                AND tenant_id = ${T}`,
            [accountUuid, athleteUuid, req.validFrom],
          );
          const nowIso = tx.now;
          const [row] = await em.execute<AthleteLinkRow[]>(
            `INSERT INTO billing_account_athletes
               (tenant_id, account_id, athlete_id, split_kind, split_value, valid_from, valid_to,
                created_at, updated_at)
             VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?::date, ?::date, ?, ?)
             ON CONFLICT (account_id, athlete_id, valid_from)
             DO UPDATE SET split_kind = EXCLUDED.split_kind, split_value = EXCLUDED.split_value,
                           valid_to = EXCLUDED.valid_to, updated_at = EXCLUDED.updated_at
             RETURNING ${LINK_SELECT}`,
            [
              tenantUuid,
              accountUuid,
              athleteUuid,
              req.splitKind,
              req.splitValue,
              req.validFrom,
              validTo,
              nowIso,
              nowIso,
            ],
          );
          await tx.audit({
            action: "billing_account.athlete_attached",
            scopePath: await tenantRoot(tx),
            target: { type: "billing_account", id: req.id },
            changes: [
              { field: "athlete", after: req.athleteId, class: "public" },
              { field: "splitKind", after: req.splitKind, class: "public" },
              { field: "splitValue", after: req.splitValue, class: "public" },
              { field: "updated", after: Number(before?.n ?? 0) > 0, class: "public" },
            ],
          });
          if (!row)
            throw coded.notFound(
              "commerce_billing_account_athlete_not_attached",
              "That athlete is not on this account",
            );
          return linkWire(row);
        },
      );
    }),
);

interface DetachAthleteRequest extends Idem {
  /** The account (path). */
  id: string;
  /** The athlete (path). */
  athleteId: string;
  /** Only the share that starts on this day; absent: every share of the athlete on the account. */
  validFrom?: string | null;
}

/** `POST /commerce/admin/billing-accounts/:id/athletes/:athleteId/detach` — take an athlete off. */
export const detachBillingAccountAthlete = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/billing-accounts/:id/athletes/:athleteId/detach",
  },
  async (req: DetachAthleteRequest): Promise<{ detached: number }> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const accountUuid = fromPublicId("billingAccount", req.id);
      const athleteUuid = fromPublicId("athlete", req.athleteId);
      const validFrom = req.validFrom ?? null;
      if (validFrom !== null && !isIsoDay(validFrom))
        throw coded.invalidArgument(
          "commerce_billing_account_input_invalid",
          "Give the first day as YYYY-MM-DD, or leave it empty",
        );
      return writeOp(
        userActor(a),
        { op: "detachBillingAccountAthlete", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { em } = tx;
          await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|school-split|${athleteUuid}`,
          ]);
          await loadAccount(em, accountUuid);
          const gone = await em.execute<{ valid_from: string }[]>(
            `DELETE FROM billing_account_athletes
              WHERE account_id = ?::uuid AND athlete_id = ?::uuid AND tenant_id = ${T}
                AND (?::date IS NULL OR valid_from = ?::date)
          RETURNING valid_from::text AS valid_from`,
            [accountUuid, athleteUuid, validFrom, validFrom],
          );
          if (!gone.length)
            throw coded.notFound(
              "commerce_billing_account_athlete_not_attached",
              "That athlete is not on this account",
            );
          await tx.audit({
            action: "billing_account.athlete_detached",
            scopePath: await tenantRoot(tx),
            target: { type: "billing_account", id: req.id },
            changes: [
              { field: "athlete", after: req.athleteId, class: "public" },
              { field: "removedShares", after: gone.length, class: "public" },
            ],
          });
          return { detached: gone.length };
        },
      );
    }),
);

/** `GET /commerce/admin/billing-accounts/:id/purchase-orders` — an account's purchase orders. */
export const adminPurchaseOrders = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/billing-accounts/:id/purchase-orders",
  },
  async (req: { id: string }): Promise<{ purchaseOrders: PurchaseOrderWire[] }> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const uuid = fromPublicId("billingAccount", req.id);
      return read(a, async (em) => {
        await loadAccount(em, uuid);
        const rows = await em.execute<PurchaseOrderRow[]>(
          `SELECT ${PO_SELECT} FROM purchase_orders p
            WHERE p.account_id = ?::uuid AND p.tenant_id = ${T}
            ORDER BY (p.status = 'closed'), p.valid_from DESC, p.number`,
          [uuid],
        );
        return { purchaseOrders: rows.map(poWire) };
      });
    }),
);

interface SavePurchaseOrderRequest extends Idem {
  /** The account (path). */
  id: string;
  /** Absent: create. */
  purchaseOrderId?: string;
  /** The school's own number; unique on the account. */
  number: string;
  /**
   * The limit in minor units (an integer, 0 or more, VAT included), or null for none. A hard cap:
   * a school invoice that would draw past it is refused, and it cannot fall below what is drawn.
   */
  capMinor?: number | null;
  validFrom: string;
  validTo?: string | null;
  /** Absent: open on create, unchanged on update. */
  status?: "open" | "closed";
  /** An update's expected version (a stale screen answers `aborted`). */
  version?: number;
}

/** `POST /commerce/admin/billing-accounts/:id/purchase-orders` — create or update a purchase order. */
export const savePurchaseOrder = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/billing-accounts/:id/purchase-orders",
  },
  async (req: SavePurchaseOrderRequest): Promise<PurchaseOrderWire> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const accountUuid = fromPublicId("billingAccount", req.id);
      const bad = (message: string) =>
        coded.invalidArgument("commerce_purchase_order_input_invalid", message);
      const number = (req.number ?? "").trim();
      if (!number) throw bad("Give the purchase order's number");
      requireMaxLength(number, 60, "number");
      const capMinor = req.capMinor ?? null;
      if (capMinor !== null && (!Number.isSafeInteger(capMinor) || capMinor < 0))
        throw bad("The limit is a whole number of minor units, 0 or more");
      const validTo = req.validTo ?? null;
      const windowBad = windowProblem(req.validFrom, validTo);
      if (windowBad) throw bad(windowBad);
      if (req.status !== undefined && req.status !== "open" && req.status !== "closed")
        throw bad("The status is open or closed");
      const existingUuid = req.purchaseOrderId
        ? fromPublicId("purchaseOrder", req.purchaseOrderId)
        : null;

      return writeOp(
        userActor(a),
        { op: "savePurchaseOrder", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { em } = tx;
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          // One writer per number on the account, so two saves cannot both pass the check.
          await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|po-number|${accountUuid}|${number}`,
          ]);
          const account = await loadAccount(em, accountUuid, true);
          const nowIso = tx.now;
          let uuid: string;
          let publicId: string;

          if (existingUuid) {
            const [current] = await em.execute<PurchaseOrderRow[]>(
              `SELECT ${PO_SELECT} FROM purchase_orders p
                WHERE p.id = ?::uuid AND p.account_id = ?::uuid AND p.tenant_id = ${T}
                FOR UPDATE OF p`,
              [existingUuid, accountUuid],
            );
            if (!current)
              throw coded.notFound("commerce_purchase_order_not_found", "purchase order not found");
            if (req.version !== undefined && Number(current.version) !== req.version)
              throw coded.aborted(
                "commerce_purchase_order_version_conflict",
                "This purchase order was changed by someone else. Reload it and try again",
              );
            // The limit is a hard cap: it cannot fall below what the order's invoices already drew.
            if (capMinor !== null && capMinor < Number(current.drawn_minor))
              throw coded.failedPrecondition(
                "commerce_purchase_order_cap_below_drawn",
                "The limit cannot be lower than what this purchase order's invoices already drew",
              );
          } else if (account.status === "archived") {
            throw coded.failedPrecondition(
              "commerce_billing_account_archived",
              "This account is archived. Make it active before adding purchase orders",
            );
          }

          const taken = await em.execute<{ id: string }[]>(
            `SELECT id::text AS id FROM purchase_orders
              WHERE account_id = ?::uuid AND tenant_id = ${T} AND number = ?
                AND id IS DISTINCT FROM ?::uuid`,
            [accountUuid, number, existingUuid],
          );
          if (taken.length)
            throw coded.alreadyExists(
              "commerce_purchase_order_number_taken",
              "This account already has a purchase order with that number",
            );

          if (existingUuid) {
            uuid = existingUuid;
            publicId = req.purchaseOrderId ?? toPublicId("purchaseOrder", existingUuid);
            await em.execute(
              `UPDATE purchase_orders
                  SET number = ?, cap_minor = ?, valid_from = ?::date, valid_to = ?::date,
                      status = COALESCE(?, status), version = version + 1, updated_at = ?
                WHERE id = ?::uuid AND tenant_id = ${T}`,
              [number, capMinor, req.validFrom, validTo, req.status ?? null, nowIso, uuid],
            );
          } else {
            publicId = newPublicId("purchaseOrder");
            uuid = fromPublicId("purchaseOrder", publicId);
            await em.execute(
              `INSERT INTO purchase_orders
                 (id, tenant_id, account_id, number, cap_minor, valid_from, valid_to, status,
                  version, created_at, updated_at)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?::date, ?::date, ?, 1, ?, ?)`,
              [
                uuid,
                tenantUuid,
                accountUuid,
                number,
                capMinor,
                req.validFrom,
                validTo,
                req.status ?? "open",
                nowIso,
                nowIso,
              ],
            );
          }

          const [saved] = await em.execute<PurchaseOrderRow[]>(
            `SELECT ${PO_SELECT} FROM purchase_orders p WHERE p.id = ?::uuid AND p.tenant_id = ${T}`,
            [uuid],
          );
          await tx.audit({
            action: "purchase_order.saved",
            scopePath: await tenantRoot(tx),
            target: {
              type: "purchase_order",
              id: publicId,
              parent: { type: "billing_account", id: req.id },
            },
            changes: [
              { field: "created", after: !existingUuid, class: "public" },
              { field: "hasLimit", after: capMinor !== null, class: "public" },
            ],
          });
          if (!saved)
            throw coded.notFound("commerce_purchase_order_not_found", "purchase order not found");
          return poWire(saved);
        },
      );
    }),
);
