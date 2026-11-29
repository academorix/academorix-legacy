import { tryFromPublicId } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { tenancy } from "~encore/clients";

import { authorityCaller, caller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { db } from "./db";
import { readDetails } from "./security-event-details";

export { recordSecurityEvent, SECURITY_ACTIONS } from "./security-events-store";
export type { SecurityAction, SecurityEventInput } from "./security-events-store";

/*
 * Security events (sign-in by realm, step f; migration 32). Recorded best effort: a failure to
 * record never fails the sign-in or change it describes (it is logged as a warning, by kind).
 *
 *   GET /identity/me/security/events          the person's own (as actor or subject)  [personal]
 *   GET /authority/security-events            the authority's (administrators)      [authority]
 *   GET /organizations/:id/security-events    the organization's (owners / admins)
 *
 * Kept two years, purged daily.
 */

export interface SecurityEventWire {
  action: string;
  actorId: string | null;
  subjectId: string | null;
  realmKind: string | null;
  details: Record<string, unknown>;
  at: string;
}

interface Row {
  action: string;
  actor_id: string | null;
  subject_id: string | null;
  realm_kind: string | null;
  /** An object; a row written before ACA-2640 holds a jsonb string (security-event-details.ts). */
  details: unknown;
  at: Date;
}

const wire = (r: Row): SecurityEventWire => ({
  action: r.action,
  actorId: r.actor_id,
  subjectId: r.subject_id,
  realmKind: r.realm_kind,
  details: readDetails(r.details),
  at: r.at.toISOString(),
});

const PAGE = 100;
const beforeOf = (v: string | undefined) => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t) : new Date(Date.now() + 60_000);
};

/** `GET /identity/me/security/events` — the person's own security events. */
export const mySecurityEvents = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/identity/me/security/events",
    tags: ["personal"],
  },
  async (req: { before?: Query<"before"> }): Promise<{ events: SecurityEventWire[] }> =>
    guard(async () => {
      const a = caller();
      const rows = await db.queryAll<Row>`
        SELECT action, actor_id, subject_id, realm_kind, details, at FROM security_events
        WHERE (actor_id = ${a.userID} OR subject_id = ${a.userID}) AND at < ${beforeOf(req.before)}
        ORDER BY at DESC LIMIT ${PAGE}`;
      return { events: rows.map(wire) };
    }),
);

async function realmEvents(kind: string, id: string, before: Date) {
  const rows = await db.queryAll<Row>`
    SELECT action, actor_id, subject_id, realm_kind, details, at FROM security_events
    WHERE realm_kind = ${kind} AND realm_id = ${id} AND at < ${before}
    ORDER BY at DESC LIMIT ${PAGE}`;
  return { events: rows.map(wire) };
}

/** `GET /authority/security-events` — the authority's security events (administrators). */
export const authoritySecurityEvents = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/authority/security-events",
    tags: ["authority"],
  },
  async (req: { before?: Query<"before"> }): Promise<{ events: SecurityEventWire[] }> =>
    guard(async () => {
      const a = authorityCaller();
      if (!a.authority.admin)
        throw coded.permissionDenied(
          "identity_authority_admin_only",
          "only the authority's administrators can do that",
        );
      return realmEvents("authority", a.authority.authorityID, beforeOf(req.before));
    }),
);

/** `GET /organizations/:id/security-events` — the organization's (owners / admins). */
export const organizationSecurityEvents = api(
  { expose: true, auth: true, method: "GET", path: "/organizations/:id/security-events" },
  async (req: { id: string; before?: Query<"before"> }): Promise<{ events: SecurityEventWire[] }> =>
    guard(async () => {
      const a = caller();
      const { role } = tryFromPublicId("account", req.id)
        ? await tenancy.organizationRoleOf({ accountId: req.id, userId: a.userID })
        : { role: null };
      if (!role) throw coded.notFound("identity_sso_not_found", "not found");
      if (role !== "owner" && role !== "admin")
        throw coded.permissionDenied(
          "identity_sso_admin_only",
          "only owners and admins can do that",
        );
      return realmEvents("organization", req.id, beforeOf(req.before));
    }),
);

/** Daily: events older than two years go. */
export const purgeSecurityEvents = api(
  { expose: false, method: "POST", path: "/internal/identity/security-events/purge" },
  async (): Promise<{ removed: number }> =>
    guard(async () => {
      const r = await db.queryRow<{ n: number }>`
        WITH gone AS (DELETE FROM security_events WHERE at < now() - interval '2 years' RETURNING 1)
        SELECT count(*)::int AS n FROM gone`;
      return { removed: r?.n ?? 0 };
    }),
);

export const _purgeSecurityEvents = new CronJob("identity-security-events-purge", {
  title: "Purge security events older than two years",
  every: "24h",
  endpoint: purgeSecurityEvents,
});
