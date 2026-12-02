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

import { guard, coded } from "#lib/errors";
import { actorUserId, tenantRoot, userActor, writeOp } from "../../commerce/services/op.service";
import { bookingPolicySettings } from "../../settings/listeners/settings-read.listener";
import { holds, me, read, staff, today, type Caller } from "../../commerce/services/shared.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Booking-policy versions (spec 058 E.8; table `policy_versions`, migration 16). Publishing
 * snapshots the academy's settings (`booking.*`, `credits.expiryDays`, `funding.parentOverride`,
 * `extras.mode`, `payg.unpaid`, `payg.mode`) plus any explicit terms into a new append-only version; a
 * booking locks the version in effect when it was quoted, so a later settings change never
 * rewrites an existing booking. `pricing.manage` only.
 *
 * A version is academy-wide (the tenant root path) or for one programme (a scope path inside the
 * caller's own `pricing.manage` grant). Versions are numbered per path; a booking takes the
 * version in effect on the most specific path that holds its session (`policyInEffect`), so a
 * programme version overrides the academy-wide one only for that programme's sessions.
 */

export interface PolicyTermsInput {
  cancelWindowHours?: number;
  lateCancel?: UnitOutcome;
  noShow?: UnitOutcome;
  excused?: UnitOutcome;
  excusedMakeUp?: boolean;
  academyCancel?: "release" | "make_up";
  holdMinutes?: number;
  creditExpiryDays?: number;
  parentOverride?: boolean;
  extrasMode?: ExtrasMode;
  paygUnpaid?: "block" | "permit";
  paygMode?: PaygMode;
}

export interface PolicyVersionWire {
  id: string;
  /** The tenant root (academy-wide) or a programme scope path. */
  scopePath: string;
  /** True for the academy-wide version line (the tenant root path). */
  academyWide: boolean;
  version: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  terms: BookingPolicy;
  createdAt: string;
  archivedAt: string | null;
}

interface Row {
  id: string;
  scope_path: string;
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
  scopePath: r.scope_path,
  academyWide: !r.scope_path.includes("."),
  version: r.version,
  effectiveFrom: r.effective_from,
  effectiveUntil: r.effective_until,
  terms: bookingPolicy(r.terms),
  createdAt: iso(r.created_at)!,
  archivedAt: iso(r.archived_at),
});

const SELECT = `SELECT id::text AS id, scope_path::text AS scope_path, version, effective_from::text AS effective_from,
         effective_until::text AS effective_until, terms, created_at, archived_at
    FROM policy_versions
   WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

const one = async (em: EntityManager, uuid: string) =>
  (await em.execute<Row[]>(`${SELECT} AND id = ?`, [uuid]))[0] ?? null;

const LTREE = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

/**
 * The path a version is published on: the tenant root when none is given, else a well-formed
 * programme path under the root and inside the caller's own `pricing.manage` grant.
 */
export function policyPath(a: Caller, root: string, scopePath: string | null | undefined): string {
  const path = scopePath?.trim();
  if (!path || path === root) {
    // The academy-wide line binds every programme: only a grant on the tenant root changes it.
    staff(a, "pricing.manage", root);
    return root;
  }
  const outside = () =>
    coded.invalidArgument(
      "commerce_policy_scope_outside_academy",
      "scopePath is outside your academy",
    );
  if (!LTREE.test(path) || path.length > 500)
    throw coded.invalidArgument("commerce_policy_scope_invalid", "scopePath is not a scope path");
  if (!path.startsWith(`${root}.`)) throw outside();
  try {
    staff(a, "pricing.manage", path);
  } catch {
    throw outside();
  }
  return path;
}

/** Terms the caller sent that the policy rules would not keep (out of range / unknown value). */
export function rejectedTerms(terms: PolicyTermsInput, base: BookingPolicy): string[] {
  const kept = bookingPolicy(terms, base);
  return (Object.keys(terms) as (keyof PolicyTermsInput)[]).filter(
    (k) => terms[k] !== undefined && kept[k] !== terms[k],
  );
}

/** `GET /commerce/admin/pricing/policies` — the versions the caller may manage, newest first, and today's settings. */
export const listPolicyVersions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/pricing/policies",
  },
  async (): Promise<{ versions: PolicyVersionWire[]; settings: BookingPolicy }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const rows = await read(a, (em) =>
        em.execute<Row[]>(`${SELECT} ORDER BY effective_from DESC, version DESC LIMIT 200`),
      );
      // The academy line for everyone with pricing.manage; a programme's own versions only
      // inside the caller's grant.
      const visible = rows.filter(
        (r) => !r.scope_path.includes(".") || holds(a, "pricing.manage", r.scope_path),
      );
      return { versions: visible.map(view), settings: await bookingPolicySettings(a.tenantID) };
    }),
);

interface PublishPolicyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** First day the version applies (YYYY-MM-DD, today or later). */
  effectiveFrom: string;
  /** Overrides on top of the academy's settings; omitted fields take the settings value. */
  terms?: PolicyTermsInput;
  /** A programme scope path (inside your grant) for a programme version; omitted = academy-wide. */
  scopePath?: string;
}

/** `POST /commerce/admin/pricing/policies` — publish (or schedule) an academy-wide or programme version. */
export const publishPolicyVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/pricing/policies",
    tags: ["financial"],
  },
  async (req: PublishPolicyRequest): Promise<PolicyVersionWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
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
          const path = policyPath(a, root, req.scopePath);
          // One publisher per academy at a time, so version numbers never collide.
          await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|policy_versions`,
          ]);
          const nextRows = await tx.em.execute<{ next: number }[]>(
            `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM policy_versions
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND scope_path = ?::ltree`,
            [path],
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
              path,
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
            scopePath: path,
            target: {
              type: "settings",
              id: toPublicId("policyVersion", id),
              label:
                path === root ? `Booking policy v${next}` : `Booking policy v${next} (${path})`,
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
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/pricing/policies/:id/archive",
    tags: ["financial"],
  },
  async (req: ArchivePolicyRequest): Promise<PolicyVersionWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const uuid = fromPublicId("policyVersion", req.id);
      return writeOp(
        userActor(a),
        { op: "archivePolicyVersion", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = await one(tx.em, uuid);
          // A programme version is archived only inside the caller's own grant; outside it the
          // version answers not_found, like another academy's.
          if (!row || (row.scope_path.includes(".") && !holds(a, "pricing.manage", row.scope_path)))
            throw coded.notFound("commerce_policy_version_not_found", "policy version not found");
          // The academy-wide line binds every programme: only a grant on the tenant root archives it.
          if (!row.scope_path.includes(".")) staff(a, "pricing.manage", row.scope_path);
          if (row.archived_at) return view(row);
          await tx.em.execute(
            `UPDATE policy_versions SET archived_at = ?
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND id = ? AND archived_at IS NULL`,
            [tx.now.toISOString(), uuid],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: row.scope_path,
            target: {
              type: "settings",
              id: req.id,
              label: row.scope_path.includes(".")
                ? `Booking policy v${row.version} (${row.scope_path})`
                : `Booking policy v${row.version}`,
            },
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
