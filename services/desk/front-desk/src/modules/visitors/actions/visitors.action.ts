import {
  checkVisitorCheckOut,
  isPastRetention,
  nextBadge,
  purposeNearMinors,
  redactVisitor,
  validateVisitorDraft,
  visitorFlags,
  visitorRetainUntil,
  VISITOR_RETENTION_DAYS,
  type VisitorEntry,
  type VisitorPurpose,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { error } from "encore.dev/log";
import { identity } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { announce, recordChange } from "#lib/realtime/changes";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../front_desk/functions/audit-publish.function";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { idempotencyStore } from "../../../infra/cache";
import { VisitorRow, type Visitor } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  deskDay,
  rememberTenant,
  requireDeskOrVisitors,
} from "../../reception/functions/shared.function";
import { recordSystemAudit } from "../functions/system-audit.function";
import type { VisitorLogWire, VisitorViewWire } from "../../front_desk/functions/wire.function";
import { gate } from "../../front_desk/functions/gate.function";
import { callerName } from "../../front_desk/functions/caller-name";

/*
 * The visitor log (M9): a display name only (no phone / ID numbers), the "never alone with
 * minors" escort flag, an overstay flag, and a daily cron that redacts the name (and company)
 * 30 days after sign-out. Audit payloads carry the badge and purpose, never the name.
 */

const DAY = 86_400_000;

function entryOf(v: Visitor): VisitorEntry {
  return {
    id: v.id as VisitorEntry["id"],
    name: v.name,
    company: v.company ?? null,
    purpose: v.purpose as VisitorPurpose,
    hostName: v.hostName,
    hostUserId: v.hostUserId ?? null,
    badge: v.badge,
    area: v.area,
    nearMinors: v.nearMinors,
    escortUserId: v.escortUserId ?? null,
    escortName: v.escortName ?? null,
    inAt: v.inAt.toISOString(),
    outAt: v.outAt?.toISOString() ?? null,
    checkedInBy: v.checkedInBy as string,
    redactedAt: v.redactedAt?.toISOString() ?? null,
  };
}

export function visitorView(v: Visitor, now = new Date()): VisitorViewWire {
  const e = entryOf(v);
  return {
    ...e,
    flags: visitorFlags(e, now),
    retainUntil: visitorRetainUntil(e),
    checkedInByName: v.checkedInByName,
  };
}

const target = (v: Visitor) => ({ type: "visitor" as const, id: v.id, label: v.badge });

/** A staff escort must be an active member of this academy; returns their name. */
async function escortName(a: AuthData, userId: string): Promise<string> {
  if (userId === a.userID) return await callerName(a);
  const { contacts } = await identity.contacts({ userIds: [userId] });
  const c = contacts[0];
  if (!c)
    throw coded.invalidArgument(
      "front_desk_choose_staff_member_to_escort",
      "choose a staff member to escort",
    );
  return c.name;
}

/** On site, today's and recent entries (within retention), escorts and the next badge. */
export const visitorLog = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/front-desk/visitors",
  },
  async (q: { date?: Query<"date"> }): Promise<VisitorLogWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requireDeskOrVisitors(a, "see the visitor log");
      const day = await deskDay(q.date);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const since = new Date(day.start.getTime() - (VISITOR_RETENTION_DAYS + 1) * DAY);
        const rows = await em.find(
          VisitorRow,
          { $or: [{ outAt: null }, { inAt: { $gte: since } }] },
          { orderBy: { inAt: "desc" }, limit: 500 },
        );
        const onSite = rows.filter((v) => !v.outAt);
        const escorts = new Map<string, string>([[a.userID, await callerName(a)]]);
        for (const v of rows) {
          if (v.escortUserId && v.escortName) escorts.set(v.escortUserId, v.escortName);
          escorts.set(v.checkedInBy as string, v.checkedInByName);
        }
        return {
          date: day.date,
          onSite: onSite.map((v) => visitorView(v)),
          today: rows
            .filter((v) => v.inAt >= day.start && v.inAt < day.end)
            .map((v) => visitorView(v)),
          recent: rows.filter((v) => v.inAt < day.start).map((v) => visitorView(v)),
          escorts: [...escorts]
            .map(([userId, name]) => ({ userId, name }))
            .sort((x, y) => x.name.localeCompare(y.name)),
          nextBadge: nextBadge(onSite),
          retentionDays: VISITOR_RETENTION_DAYS,
        };
      });
    }),
);

interface CheckInVisitorRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  company?: string | null;
  purpose: string;
  hostName: string;
  hostUserId?: string | null;
  area: string;
  nearMinors?: boolean;
  escortUserId?: string | null;
}

/** Sign a visitor in with the next free badge. `visitors.manage`. */
export const checkInVisitor = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/visitors",
    tags: ["safety-always"],
  },
  async (req: CheckInVisitorRequest): Promise<VisitorViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, "visitors.manage", null);
      const errors = validateVisitorDraft({ ...req, purpose: req.purpose as VisitorPurpose });
      const first = Object.values(errors)[0];
      if (first) throw coded.invalidArgument("front_desk_invalid_argument", first);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "checkInVisitor",
          key: req.idempotencyKey,
        },
        async () => {
          const escort = req.escortUserId ?? null;
          const escortN = escort ? await escortName(a, escort) : null;
          const orm = await getOrm();
          const v = await withTenant(orm, a, async (em) => {
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `visitors:${a.tenantID}`,
            ]);
            await rememberTenant(em, a.tenantID);
            const onSite = await em.find(VisitorRow, { outAt: null });
            const visitor = em.create(VisitorRow, {
              id: newPublicId("visitor"),
              tenantId: a.tenantID as never,
              name: req.name.trim(),
              company: req.company?.trim() || null,
              purpose: req.purpose,
              hostName: req.hostName.trim(),
              hostUserId: req.hostUserId ?? null,
              badge: nextBadge(onSite),
              area: req.area.trim(),
              nearMinors: req.nearMinors ?? purposeNearMinors(req.purpose as VisitorPurpose),
              escortUserId: escort,
              escortName: escortN,
              inAt: new Date(),
              outAt: null,
              checkedInBy: a.userID as never,
              checkedInByName: await callerName(a),
              redactedAt: null,
            });
            await em.flush();
            return visitor;
          });
          await recordAudit(a, a.tenantID, {
            action: "visitor.checked_in",
            scopePath: a.grantedPaths[0] ?? "root",
            target: target(v),
            changes: [
              { field: "badge", after: v.badge, class: "public" },
              { field: "purpose", after: v.purpose, class: "public" },
              { field: "area", after: v.area, class: "public" },
              { field: "nearMinors", after: v.nearMinors, class: "public" },
              { field: "escortUserId", after: v.escortUserId ?? null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, TENANT_ROOT(a), "visitor", v.id, "create"),
            ),
          );
          return visitorView(v);
        },
      );
    }),
);

/** Visitors have no scope node: they are tenant-wide, so a notice goes to the tenant root. */
const TENANT_ROOT = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "";

async function visitorWrite(
  a: AuthData & { tenantID: string },
  visitorId: string,
  fn: (v: Visitor) => void,
): Promise<Visitor> {
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => {
    const v = await em.findOne(VisitorRow, { id: visitorId as never });
    if (!v) throw coded.notFound("front_desk_visitor_not_found", "visitor not found");
    fn(v);
    await em.flush();
    return v;
  });
}

/** Sign a visitor out (once). `visitors.manage`. */
export const checkOutVisitor = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/front-desk/visitors/:visitorId/check-out",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    visitorId: string;
  }): Promise<VisitorViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, "visitors.manage", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "checkOutVisitor",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const v = await visitorWrite(a, req.visitorId, (row) => {
            const why = checkVisitorCheckOut(entryOf(row), now.toISOString());
            if (why) throw coded.failedPrecondition("front_desk_failed_precondition", why);
            row.outAt = now;
          });
          await recordAudit(a, a.tenantID, {
            action: "visitor.checked_out",
            scopePath: a.grantedPaths[0] ?? "root",
            target: target(v),
            changes: [{ field: "outAt", before: null, after: now.toISOString(), class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, TENANT_ROOT(a), "visitor", v.id, "update"),
            ),
          );
          return visitorView(v);
        },
      );
    }),
);

/** Assign (or clear) the staff escort of a visitor on site. `visitors.manage`. */
export const assignVisitorEscort = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/front-desk/visitors/:visitorId/escort",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    visitorId: string;
    escortUserId: string | null;
  }): Promise<VisitorViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, "visitors.manage", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "assignVisitorEscort",
          key: req.idempotencyKey,
        },
        async () => {
          const name = req.escortUserId ? await escortName(a, req.escortUserId) : null;
          let before: string | null = null;
          const v = await visitorWrite(a, req.visitorId, (row) => {
            if (row.outAt)
              throw coded.failedPrecondition(
                "front_desk_this_visitor_has_already_signed_out",
                "this visitor has already signed out",
              );
            before = row.escortUserId ?? null;
            row.escortUserId = req.escortUserId;
            row.escortName = name;
          });
          await recordAudit(a, a.tenantID, {
            action: "visitor.escorted",
            scopePath: a.grantedPaths[0] ?? "root",
            target: target(v),
            changes: [
              { field: "escortUserId", before, after: req.escortUserId, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, TENANT_ROOT(a), "visitor", v.id, "update"),
            ),
          );
          return visitorView(v);
        },
      );
    }),
);

// --- retention ---------------------------------------------------------------------------------

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  // guard-queries: global desk_tenants lists every academy with visitor rows (ids only) for the retention cron.
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id FROM desk_tenants");
  return rows.map((r) => r.tenant_id);
}

/** Redact one academy's entries past retention; returns how many. */
export async function redactVisitors(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const cutoff = new Date(now.getTime() - VISITOR_RETENTION_DAYS * DAY);
  const done = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const due = await em.find(VisitorRow, { redactedAt: null, outAt: { $ne: null, $lte: cutoff } });
    const out: Visitor[] = [];
    for (const v of due) {
      const e = entryOf(v);
      if (!isPastRetention(e, now)) continue;
      const r = redactVisitor(e, now.toISOString());
      v.name = r.name;
      v.company = r.company;
      v.redactedAt = now;
      out.push(v);
    }
    await em.flush();
    return out;
  });
  for (const v of done)
    await recordSystemAudit(tenantId, "Visitor retention", {
      action: "visitor.redacted",
      scopePath: "root",
      target: target(v),
      reason: `Retention: ${VISITOR_RETENTION_DAYS} days after sign-out`,
      dedupeKey: `visitor.redacted:${v.id}`,
    });
  return done.length;
}

/** Internal: redact every academy's visitor names past retention (the daily cron's body). */
export const redactVisitorsDaily = api(
  { expose: false, method: "POST", path: "/internal/front-desk/visitors/redact" },
  async (): Promise<{ redacted: number }> => {
    let redacted = 0;
    for (const t of await knownTenants())
      try {
        redacted += await redactVisitors(t);
      } catch (e) {
        error("visitor redaction failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { redacted };
  },
);
