import {
  actionsWithRetention,
  AUDIT_TARGET_LABELS,
  RETENTION_CLASSES,
  decodeCursor,
  encodeCursor,
  isAuditAction,
  labelClass,
  redactEvent,
  specialLabelTargets,
  type AuditEvent,
  type RetentionClass,
  type RevealGrant,
} from "@academorix/audit";
import { parseIsoDateTime } from "@academorix/domain";
import { assertLtreePath, fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { raw } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";

import { actorOf } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, scopeWithinGrants, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { chainStatus, verifyTenantChain } from "../services/chain.service";
import { AuditEventRow } from "../../../database/entities/entities";
import { auditRecorded } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import {
  isSafeguardingEvent,
  caseEventShown,
  caseTarget,
  caseVisibleSql,
  notCaseKey,
  notReporterSql,
  redactSafeguardingView,
  withholdReporter,
} from "../functions/safeguarding.function";
import type {
  AuditChainStatusWire,
  AuditEventViewWire,
  AuditLogPageWire,
  AuditRevealGrantWire,
  AuditSummaryWire,
  RecordHistoryWire,
} from "../functions/wire.function";
import { actorNames } from "./caller-name";

function revealGrant(a: AuthData): RevealGrant {
  return { pii: can(a, "audit.reveal_pii", null), special: can(a, "audit.reveal_special", null) };
}

/**
 * ACA-3192: lists (the log and a record's history) stay masked for EVERY reader, a holder of
 * `audit.reveal_pii` / `audit.reveal_special` too. Their grant only says who may reveal
 * (`canReveal`); the values come one event at a time through `revealAuditEvent`, with a stated
 * reason, and that reveal is itself logged (`record.viewed`).
 */
const LIST_GRANT: RevealGrant = Object.freeze({ pii: false, special: false });

/**
 * The restricted key to a safeguarding case (the DSL rota; never implied by owner / admin). Its
 * audit events are hidden from everyone else and redacted for the people who hold it (ACA-2200).
 */
const canReadCases = (a: AuthData): boolean => can(a, "safeguarding.cases.read", null);

function view(e: AuditEvent, grant: RevealGrant): AuditEventViewWire {
  // ACA-4003: a medical record's label arrives masked (`target.label` is the mask) unless the grant
  // reveals special category; `labelMasked` stays server-side (the wire carries `redacted`).
  const { labelMasked: _l, ...v } = redactEvent(e, grant);
  return withholdReporter(redactSafeguardingView(v as AuditEventViewWire));
}

/**
 * ACA-4003: the target types whose label is special category (a medical record's; an old injury's
 * label is its diagnosis). The text search never looks at their label: lists are masked for every
 * reader (ACA-3192), so a match would tell the searcher what the masked label says.
 */
const SPECIAL_LABEL_TYPES: readonly string[] = specialLabelTargets();

interface AuditLogRequest {
  actorUserId?: Query<"actorUserId">;
  action?: Query<"action">;
  module?: Query<"module">;
  retention?: Query<"retention">;
  targetType?: Query<"targetType">;
  targetId?: Query<"targetId">;
  athleteId?: Query<"athleteId">;
  from?: Query<"from">;
  to?: Query<"to">;
  scopePath?: Query<"scopePath">;
  q?: Query<"q">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

/** The tenant's audit log, newest first, limited to the caller's granted scopes and redacted for them. */
export const auditLog = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/audit/log" },
  async (req: AuditLogRequest): Promise<AuditLogPageWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "audit.view", null);
      if (req.action && !isAuditAction(req.action))
        throw coded.invalidArgument("audit_action_unknown", "unknown action");
      if (req.retention && !Object.hasOwn(RETENTION_CLASSES, req.retention))
        throw coded.invalidArgument("audit_retention_unknown", "unknown retention class");
      let scopePath: string | null = null;
      if (req.scopePath) {
        scopePath = scopeWithinGrants(a, assertLtreePath(req.scopePath));
        if (!scopePath)
          throw coded.invalidArgument(
            "audit_scope_outside_access",
            "scopePath is outside your access",
          );
      }
      if (req.from) parseIsoDateTime(req.from, "from");
      if (req.to) parseIsoDateTime(req.to, "to");
      const limit = Math.max(1, Math.min(100, Math.trunc(req.limit ?? 50)));
      const before = req.cursor ? decodeCursor(req.cursor) : null;
      if (req.cursor && before === null)
        throw coded.invalidArgument("invalid_cursor", "invalid cursor");
      const grant = revealGrant(a);
      const cases = canReadCases(a);
      const orm = await getOrm();
      return withScope(orm, a, async (em, scope) => {
        const where: Record<string, unknown> = {};
        if (req.actorUserId) where.actorUserId = req.actorUserId;
        if (req.retention) {
          const of = actionsWithRetention(req.retention as RetentionClass);
          where.action = { $in: req.action ? of.filter((x) => x === req.action) : of };
        } else if (req.action) where.action = req.action;
        if (req.module) where.module = req.module;
        if (req.targetType) where.targetType = req.targetType;
        if (req.targetId) where.targetId = req.targetId;
        if (req.athleteId) where.athleteId = req.athleteId;
        if (req.from || req.to)
          where.occurredAt = {
            ...(req.from ? { $gte: new Date(req.from) } : {}),
            ...(req.to ? { $lt: new Date(req.to) } : {}),
          };
        if (before !== null) where.seq = { $lt: before };
        const and: Record<string, unknown>[] = [];
        if (scopePath) and.push({ [raw((al) => `${al}.scope_path <@ ?::ltree`, [scopePath])]: [] });
        // No safeguarding case event for a caller who may not read cases (ACA-2200), and none for
        // anyone through a child (athleteId) or a non-case id: no query ties a child to a case.
        // A reader of cases sees only the allow-listed case events.
        const tiesChild = !!req.athleteId || (!!req.targetId && notCaseKey(req.targetId));
        and.push({ [raw((al) => caseVisibleSql(al, cases && !tiesChild), [])]: [] });
        // A filter by actor or by name never matches a reporter's event (it would name them).
        if (req.actorUserId || req.q?.trim())
          and.push({ [raw((al) => notReporterSql(al), [])]: [] });
        if (req.q?.trim()) {
          const like = `%${req.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          const marks = SPECIAL_LABEL_TYPES.map(() => "?").join(", ");
          and.push({
            [raw(
              (al) =>
                `(${al}.event->'actor'->>'name' ILIKE ? OR (${al}.event->'target'->>'label' ILIKE ? AND ${al}.target_type NOT IN (${marks})) OR ${al}.action ILIKE ?)`,
              [like, like, ...SPECIAL_LABEL_TYPES, like],
            )]: [],
          });
        }
        if (and.length) where.$and = and;
        const rows = await em.find(AuditEventRow, where, {
          orderBy: { seq: "desc" },
          limit: limit + 1,
        });
        const page = rows.slice(0, limit);
        const pred = scope.sql("scope_path", 1);
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        // The filter lists never name the reporter or the scope of a hidden case event.
        const visible = caseVisibleSql("audit_events", cases);
        const actors = await em.execute<{ userId: string; name: string }[]>(
          `SELECT DISTINCT actor_user_id AS "userId", event->'actor'->>'name' AS name
             FROM audit_events WHERE tenant_id = ?::uuid AND actor_user_id IS NOT NULL AND ${visible}
               AND ${notReporterSql("audit_events")} AND ${pred.sql.replace(/\$\d+/g, "?")}
             ORDER BY name LIMIT 200`,
          [tenantUuid, ...pred.params],
        );
        const scopes = await em.execute<{ path: string }[]>(
          `SELECT DISTINCT scope_path::text AS path FROM audit_events
             WHERE tenant_id = ?::uuid AND ${visible} AND ${pred.sql.replace(/\$\d+/g, "?")} ORDER BY path LIMIT 200`,
          [tenantUuid, ...pred.params],
        );
        return {
          items: page.map((r) => view(r.event as AuditEvent, LIST_GRANT)),
          nextCursor: rows.length > limit ? encodeCursor(page.at(-1)!.seq) : null,
          chain: await chainStatus(em),
          canReveal: grant,
          actors,
          scopes: scopes.map((s) => ({ path: s.path, label: s.path.split(".").at(-1) ?? s.path })),
        };
      });
    }),
);

interface HistoryRequest {
  targetType: string;
  targetId: string;
}

/** Every event on one record; an athlete's also includes records that belong to them. */
export const recordHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/audit/history/:targetType/:targetId",
  },
  async (req: HistoryRequest): Promise<RecordHistoryWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "audit.view", null) && !can(a, "athletes.view", null))
        throw coded.permissionDenied("missing_permission", "missing permission audit.view");
      if (!Object.hasOwn(AUDIT_TARGET_LABELS, req.targetType))
        throw coded.invalidArgument(
          "audit_target_type_unknown",
          "targetType must be a known record type such as athlete",
        );
      // Ids are uuids, prefixed public ids (ath_…) or a literal such as settings/"commerce".
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(req.targetId))
        throw coded.invalidArgument(
          "audit_target_id_invalid",
          "targetId must be a record id such as ath_01…",
        );
      const grant = revealGrant(a);
      const cases = canReadCases(a);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const or: Record<string, unknown>[] = [
          { targetType: req.targetType, targetId: req.targetId },
          {
            [raw(
              (al) =>
                `(${al}.event->'target'->'parent'->>'type' = ? AND ${al}.event->'target'->'parent'->>'id' = ?)`,
              [req.targetType, req.targetId],
            )]: [],
          },
        ];
        if (req.targetType === "athlete") or.push({ athleteId: req.targetId });
        // Filtered BEFORE the limit of 500: a hidden case event can never push a visible one out of
        // the page, nor is the count of hidden events ever shown.
        const where: Record<string, unknown> = { $or: or };
        // ... and never through a child or a non-case id, even for a holder (ACA-2200).
        const hideCases = !cases || req.targetType === "athlete" || notCaseKey(req.targetId);
        where.$and = [{ [raw((al) => caseVisibleSql(al, !hideCases), [])]: [] }];
        const rows = await em.find(AuditEventRow, where, {
          orderBy: { seq: "desc" },
          limit: 500,
        });
        return {
          targetType: req.targetType,
          targetId: req.targetId,
          // A safeguarding case event is part of the history only for a caller who may read cases
          // (an athlete's history reaches the case through `athleteId`, a case's through its id).
          items: rows
            .filter((r) => caseEventShown(r.event as AuditEvent, !hideCases))
            .map((r) => view(r.event as AuditEvent, LIST_GRANT)),
          canReveal: grant,
          chain: await chainStatus(em),
        };
      });
    }),
);

interface RevealRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  reason: string;
}

/** One event with the values the caller may reveal. The reveal is itself audited (`record.viewed`). */
export const revealAuditEvent = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/audit/reveal" },
  async (req: RevealRequest): Promise<AuditEventViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "audit.view", null);
      const grant = revealGrant(a);
      if (!grant.pii && !grant.special)
        throw coded.permissionDenied("missing_permission", "missing permission audit.reveal_pii");
      const reason = req.reason?.trim() ?? "";
      if (reason.length < 3)
        throw coded.invalidArgument("audit_reason_required", "a reason is required");
      // Authorise before the helper (C-37): a replay never runs the callback.
      const orm = await getOrm();
      const e = await withScope(orm, a, async (em: EntityManager) => {
        const row = await em.findOne(AuditEventRow, { id: req.eventId as never });
        if (!row) throw coded.notFound("audit_event_not_found", "audit event not found");
        // Not even its existence is told to a caller who may not read cases (ACA-2200).
        if (!caseEventShown(row.event as AuditEvent, canReadCases(a)))
          throw coded.notFound("audit_event_not_found", "audit event not found");
        return row.event as AuditEvent;
      });
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "reveal", key: req.idempotencyKey },
        async () => {
          await auditRecorded.publish({
            version: 1,
            dedupeKey: `reveal:${req.idempotencyKey}`,
            tenantId: a.tenantID,
            scopePath: e.scopePath,
            actor: actorOf(a, await actorNames(a)),
            action: "record.viewed",
            target: {
              // A case event shows the case's id and reference only: an old case read carries the
              // child's id and first name.
              ...(isSafeguardingEvent(e)
                ? caseTarget(e.target)
                : {
                    type: e.target.type,
                    id: e.target.id,
                    // ACA-4003: never copy a medical label (an old one may be a diagnosis).
                    label:
                      labelClass(e.target.type) === "special"
                        ? AUDIT_TARGET_LABELS[e.target.type]
                        : e.target.label,
                  }),
              // A reveal of a case event never carries the child, even for an old event that does.
              athleteId: isSafeguardingEvent(e) ? null : (e.target.athleteId ?? null),
              eventId: null,
              parent: null,
            },
            changes: [],
            // No free text on a case event's reveal: the reason is asked for, not written there.
            reason: isSafeguardingEvent(e) ? "Audit reveal" : `Audit reveal: ${reason}`,
            requestId: newPublicId("event"),
            idempotencyKey: req.idempotencyKey,
            ipHash: null,
            uaHash: null,
            occurredAt: new Date().toISOString(),
          });
          return view(e, grant);
        },
      );
    }),
);

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `GET /audit/summary` — the log page's KPI group. Counted in the database over the caller's
 * granted scopes (the log is cursor-paginated, so loaded rows can't give these figures).
 */
export const auditSummary = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/audit/summary" },
  async (): Promise<AuditSummaryWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "audit.view", null);
      const now = Date.now();
      const day = new Date(now - DAY_MS);
      const week = new Date(now - 7 * DAY_MS);
      return withScope(await getOrm(), a, async (em, scope) => {
        const cases = canReadCases(a);
        const since = (d: Date) => ({
          occurredAt: { $gte: d },
          $and: [{ [raw((al) => caseVisibleSql(al, cases), [])]: [] }],
        });
        const visible = caseVisibleSql("audit_events", cases);
        const pred = scope.sql("scope_path", 1);
        const [actors] = await em.execute<{ n: string | number }[]>(
          `SELECT COUNT(DISTINCT actor_user_id) AS n FROM audit_events
             WHERE tenant_id = ?::uuid AND occurred_at >= ? AND actor_user_id IS NOT NULL
               AND ${visible} AND ${pred.sql.replace(/\$\d+/g, "?")}`,
          [fromPublicId("tenant", a.tenantID), week, ...pred.params],
        );
        return {
          events24h: await em.count(AuditEventRow, since(day)),
          events7d: await em.count(AuditEventRow, since(week)),
          security7d: await em.count(AuditEventRow, {
            ...since(week),
            action: { $in: actionsWithRetention("security") },
          }),
          sensitiveReads7d: await em.count(AuditEventRow, {
            ...since(week),
            action: "record.viewed",
          }),
          actors7d: Number(actors?.n ?? 0),
        };
      });
    }),
);

/** Re-verify the whole chain now. */
export const verifyAuditChain = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/audit/verify" },
  async (): Promise<AuditChainStatusWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "audit.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, (em) => verifyTenantChain(em));
    }),
);

export type { AuditRevealGrantWire };
