import {
  bookingPolicy,
  type BookingPolicy,
  type ExtrasMode,
  type PaygMode,
  type UnitOutcome,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import { guard, coded } from "../../../lib/errors";
import { actorUserId, tenantRoot, userActor, writeOp } from "../op";
import { bookingPolicySettings } from "../settings-read";
import { me, read, staff, today } from "../shared";

/*
 * Booking-policy versions (spec 058 E.8; table `policy_versions`, migration 16). Publishing
 * snapshots the academy's settings (`booking.*`, `credits.expiryDays`, `funding.parentOverride`,
 * `extras.mode`, `payg.unpaid`, `payg.mode`) plus any explicit terms into a new append-only version; a
 * booking locks the version in effect when it was quoted, so a later settings change never
 * rewrites an existing booking. `pricing.manage` only.
 *
 * shortcut: academy-wide versions only (the tenant root path); per-programme versions come with
 * the pricing admin screens (E.7).
 */

export interface PolicyTermsInput {
  cancelWindowHours?: number;
  lateCancel?: UnitOutcome;
  noShow?: UnitOutcome;
  excused?: UnitOutcome;
  excusedMakeUp?: boolean;
  academyCancel?: "release" | "make_up" | "refund";
  holdMinutes?: number;
  creditExpiryDays?: number;
  parentOverride?: boolean;
  extrasMode?: ExtrasMode;
  paygUnpaid?: "block" | "permit";
  paygMode?: PaygMode;
}

export interface PolicyVersionWire {
  id: string;
  version: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  terms: BookingPolicy;
  createdAt: string;
  archivedAt: string | null;
}

interface Row {
  id: string;
  version: number;
  effective_from: string;
  effective_until: string | null;
  terms: Partial<BookingPolicy>;
  created_at: string | Date;
  archived_at: string | Date | null;
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

const view = (r: Row): PolicyVersionWire => ({
  id: toPublicId("policyVersion", r.id),
  version: r.version,
  effectiveFrom: r.effective_from,
  effectiveUntil: r.effective_until,
  terms: bookingPolicy(r.terms),
  createdAt: iso(r.created_at)!,
  archivedAt: iso(r.archived_at),
});

const SELECT = `SELECT id::text AS id, version, effective_from::text AS effective_from,
         effective_until::text AS effective_until, terms, created_at, archived_at
    FROM policy_versions
   WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

const one = async (em: EntityManager, uuid: string) =>
  (await em.execute<Row[]>(`${SELECT} AND id = ?`, [uuid]))[0] ?? null;

/** Terms the caller sent that the policy rules would not keep (out of range / unknown value). */
export function rejectedTerms(terms: PolicyTermsInput, base: BookingPolicy): string[] {
  const kept = bookingPolicy(terms, base);
  return (Object.keys(terms) as (keyof PolicyTermsInput)[]).filter(
    (k) => terms[k] !== undefined && kept[k] !== terms[k],
  );
}

/** `GET /commerce/admin/pricing/policies` — every version, newest first, and today's settings. */
export const listPolicyVersions = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/pricing/policies" },
  async (): Promise<{ versions: PolicyVersionWire[]; settings: BookingPolicy }> =>
    guard(async () => {
      const a = me();
      staff(a, "pricing.manage");
      const rows = await read(a, (em) =>
        em.execute<Row[]>(`${SELECT} ORDER BY effective_from DESC, version DESC LIMIT 200`),
      );
      return { versions: rows.map(view), settings: await bookingPolicySettings(a.tenantID) };
    }),
);

interface PublishPolicyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** First day the version applies (YYYY-MM-DD, today or later). */
  effectiveFrom: string;
  /** Overrides on top of the academy's settings; omitted fields take the settings value. */
  terms?: PolicyTermsInput;
}

/** `POST /commerce/admin/pricing/policies` — publish (or schedule) a new academy-wide version. */
export const publishPolicyVersion = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/pricing/policies",
    tags: ["financial"],
  },
  async (req: PublishPolicyRequest): Promise<PolicyVersionWire> =>
    guard(async () => {
      const a = me();
      staff(a, "pricing.manage");
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(req.effectiveFrom) ||
        Number.isNaN(Date.parse(req.effectiveFrom))
      )
        throw coded.invalidArgument(
          "commerce_effectivefrom_must_be_date_yyyy_mm",
          "effectiveFrom must be a date (YYYY-MM-DD)",
        );
      if (req.effectiveFrom < today())
        throw coded.invalidArgument(
          "commerce_effectivefrom_cannot_be_in_past",
          "effectiveFrom cannot be in the past",
        );
      const base = await bookingPolicySettings(a.tenantID);
      const terms = req.terms ?? {};
      const bad = rejectedTerms(terms, base);
      if (bad.length)
        throw coded.invalidArgument(
          "commerce_invalid_policy_terms",
          `invalid policy terms: ${bad.join(", ")}`,
        );
      const policy = bookingPolicy(terms, base);

      return writeOp(
        userActor(a),
        { op: "publishPolicyVersion", key: req.idempotencyKey, request: req },
        async (tx) => {
          const root = await tenantRoot(tx);
          // One publisher per academy at a time, so version numbers never collide.
          await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|policy_versions`,
          ]);
          const nextRows = await tx.em.execute<{ next: number }[]>(
            `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM policy_versions
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND scope_path = ?::ltree`,
            [root],
          );
          const next = Number(nextRows[0]?.next ?? 1);
          const id = fromPublicId("policyVersion", newPublicId("policyVersion"));
          const user = actorUserId(tx.actor);
          await tx.em.execute(
            `INSERT INTO policy_versions
               (id, tenant_id, scope_path, version, effective_from, terms, created_by, created_at)
             VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::ltree, ?, ?, ?::jsonb, ?, ?)`,
            [
              id,
              root,
              next,
              req.effectiveFrom,
              JSON.stringify(policy),
              user ? fromPublicId("user", user) : null,
              tx.now.toISOString(),
            ],
          );
          const row = (await one(tx.em, id))!;
          await tx.audit({
            action: "settings.updated",
            scopePath: root,
            target: {
              type: "settings",
              id: toPublicId("policyVersion", id),
              label: `Booking policy v${next}`,
            },
            changes: (Object.keys(policy) as (keyof BookingPolicy)[])
              .filter((k) => policy[k] !== base[k])
              .map((k) => ({
                field: k,
                before: base[k],
                after: policy[k],
                class: "public" as const,
              })),
            idempotencyKey: req.idempotencyKey,
          });
          return view(row);
        },
      );
    }),
);

interface ArchivePolicyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/** `PUT /commerce/admin/pricing/policies/:id/archive` — stop a version applying to new bookings (no-op when archived). */
export const archivePolicyVersion = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/pricing/policies/:id/archive",
    tags: ["financial"],
  },
  async (req: ArchivePolicyRequest): Promise<PolicyVersionWire> =>
    guard(async () => {
      const a = me();
      staff(a, "pricing.manage");
      const uuid = fromPublicId("policyVersion", req.id);
      return writeOp(
        userActor(a),
        { op: "archivePolicyVersion", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = await one(tx.em, uuid);
          if (!row)
            throw coded.notFound("commerce_policy_version_not_found", "policy version not found");
          if (row.archived_at) return view(row);
          await tx.em.execute(
            `UPDATE policy_versions SET archived_at = ?
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND id = ? AND archived_at IS NULL`,
            [tx.now.toISOString(), uuid],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: req.id, label: `Booking policy v${row.version}` },
            changes: [
              { field: "archivedAt", before: null, after: tx.now.toISOString(), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view((await one(tx.em, uuid))!);
        },
      );
    }),
);
