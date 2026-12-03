/**
 * The AI activity view (ACA-2745, flag `ai.policies`, off in production): every AI connection and
 * action in the academy, by person, client and channel, read from the sealed audit log.
 *
 *   GET  /audit/ai-activity          owners and admins (`audit.view`), within their granted scopes
 *   POST /audit/ai-activity/export   the same rows as CSV (`audit.view`); the export is audited
 *   GET  /audit/ai-activity/mine     a member's own AI activity (Connected apps), any member
 *
 * A row is ids, words and counts only (`ai-activity-rules.ts` `aiActivityItem`): never message
 * text, a tool's arguments or output, a reason or a child's id. Special-category words are hidden
 * without `audit.reveal_special`. Tenant and scope come from the session (AuthData), never from a
 * parameter; the person filter of the member's own view is always the caller.
 */
import { decodeCursor, encodeCursor, type RevealGrant } from "@academorix/audit";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import { parseIsoDateTime } from "@academorix/domain";
import { raw } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { config } from "~encore/clients";

import { actorOf } from "../../../../../service-kit/audit";
import type { AuthData } from "../../../../../service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import {
  AI_ACTIVITY_EXPORT_MAX,
  AI_ACTIVITY_PAGE_MAX,
  CLIENT_TARGET_TYPES,
  aiActionsOf,
  aiActivityCsv,
  aiActivityItem,
  aiActivitySql,
  cleanName,
  parseAiActivityFilter,
  type AiActivityFilter,
  type AiActivityFilterInput,
  type AiActivityItem,
} from "../services/ai-activity-rules";
import { AuditEventRow } from "../../../database/entities/entities";
import { auditRecorded } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import type {
  AiActivityExportWire,
  AiActivityPageWire,
  MyAiActivityPageWire,
} from "../functions/wire.function";
import { callerName, actorNames } from "./caller-name";

/** The academy admin's AI controls and views (ACA-2744, ACA-2745, ACA-2747). */
const ACTIVITY_FLAG = "ai.policies";

/** Seams for the Encore tests (the flag); production uses config. */
export const aiActivityDeps = {
  /** Whether the view is on for this academy. Unreadable: off (the view fails closed). */
  flagOn: async (a: AuthData): Promise<boolean> => {
    try {
      return (await config.capabilityFlag({ key: ACTIVITY_FLAG }, { authData: a })).on;
    } catch {
      return false;
    }
  },
};

type Caller = AuthData & { tenantID: string };

const revealOf = (a: AuthData): RevealGrant => ({
  pii: can(a, "audit.reveal_pii", null),
  special: can(a, "audit.reveal_special", null),
});

/** A checked filter, or the coded refusal of its first wrong part. */
function filterOf(input: AiActivityFilterInput): AiActivityFilter {
  const out = parseAiActivityFilter(input);
  if (!out.ok) throw coded.invalidArgument(out.problem, "the AI activity filter is not valid");
  return out.filter;
}

interface Range {
  from: string | null;
  to: string | null;
}

function rangeOf(from: string | undefined, to: string | undefined): Range {
  if (from) parseIsoDateTime(from, "from");
  if (to) parseIsoDateTime(to, "to");
  return { from: from || null, to: to || null };
}

function cursorOf(cursor: string | undefined): number | null {
  if (!cursor) return null;
  try {
    const seq = decodeCursor(cursor);
    if (seq !== null) return seq;
  } catch {
    // answered below
  }
  throw coded.invalidArgument("invalid_cursor", "invalid cursor");
}

const pageSize = (limit: number | undefined): number =>
  Math.max(1, Math.min(AI_ACTIVITY_PAGE_MAX, Math.trunc(limit ?? AI_ACTIVITY_PAGE_MAX)));

/** Newest first: up to `take` AI activity rows matching the filter, below `before`. */
async function readRows(
  em: EntityManager,
  f: AiActivityFilter,
  range: Range,
  before: number | null,
  take: number,
  grant: RevealGrant,
): Promise<{ items: AiActivityItem[]; more: boolean }> {
  const q = aiActivitySql("x", f);
  const where: Record<string, unknown> = {
    $and: [{ [raw((al) => aiActivitySql(al, f).sql, q.params)]: [] }],
  };
  if (range.from || range.to)
    where.occurredAt = {
      ...(range.from ? { $gte: new Date(range.from) } : {}),
      ...(range.to ? { $lt: new Date(range.to) } : {}),
    };
  if (before !== null) where.seq = { $lt: before };
  const rows = await em.find(AuditEventRow, where, { orderBy: { seq: "desc" }, limit: take + 1 });
  const items: AiActivityItem[] = [];
  for (const r of rows.slice(0, take)) {
    const item = aiActivityItem(r.event, grant);
    if (item) items.push(item);
  }
  return { items, more: rows.length > take };
}

/** `?` placeholders for a scope predicate built with `$n` ones. */
const qmarks = (sql: string): string => sql.replace(/\$\d+/g, "?");

const list = (n: number): string => Array.from({ length: n }, () => "?").join(", ");

/**
 * Fill the names of people a system fact names only by id (STOP in a chat app, a leaver's
 * erasure), from their own latest event in the reader's scopes.
 */
async function fillNames(
  em: EntityManager,
  tenantUuid: string,
  pred: { sql: string; params: string[] },
  items: AiActivityItem[],
): Promise<void> {
  const ids = [
    ...new Set(
      items
        .filter((i) => i.person.userId !== null && i.person.name === null)
        .map((i) => i.person.userId)
        .filter((id): id is string => id !== null),
    ),
  ];
  if (!ids.length) return;
  const rows = await em.execute<{ userId: string; name: string | null }[]>(
    `SELECT DISTINCT ON (actor_user_id) actor_user_id AS "userId", event->'actor'->>'name' AS name
       FROM audit_events
      WHERE tenant_id = ?::uuid AND actor_user_id IN (${list(ids.length)}) AND ${qmarks(pred.sql)}
      ORDER BY actor_user_id, seq DESC`,
    [tenantUuid, ...ids, ...pred.params],
  );
  const names = new Map(rows.map((r) => [r.userId, cleanName(r.name)]));
  for (const i of items)
    if (i.person.userId !== null && i.person.name === null)
      i.person.name = names.get(i.person.userId) ?? null;
}

interface AiActivityRequest {
  /** A member's user id (`usr_…`). */
  person?: Query<"person">;
  /** An outside app's name or client id. */
  client?: Query<"client">;
  /** chat | mcp | whatsapp | telegram | email | apple */
  channel?: Query<"channel">;
  /** grant | revoke | channel_link | tool_call | approval | refusal | control */
  kind?: Query<"kind">;
  from?: Query<"from">;
  to?: Query<"to">;
  cursor?: Query<"cursor">;
  /** 1–50, default 50. */
  limit?: Query<number, "limit">;
}

/** The academy's AI activity, newest first, within the caller's scopes (`audit.view`). */
export const aiActivity = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/audit/ai-activity" },
  async (req: AiActivityRequest): Promise<AiActivityPageWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "audit.view", null);
      const f = filterOf(req);
      const range = rangeOf(req.from, req.to);
      const before = cursorOf(req.cursor);
      const grant = revealOf(a);
      const off: AiActivityPageWire = {
        enabled: false,
        items: [],
        nextCursor: null,
        people: [],
        clients: [],
        canRevealSpecial: grant.special,
      };
      if (!(await aiActivityDeps.flagOn(a))) return off;
      const take = pageSize(req.limit);
      return withScope(await getOrm(), a, async (em, scope) => {
        const page = await readRows(em, f, range, before, take, grant);
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const pred = scope.sql("scope_path", 1);
        await fillNames(em, tenantUuid, pred, page.items);
        const actions = aiActionsOf();
        const people = await em.execute<{ userId: string; name: string | null }[]>(
          `SELECT DISTINCT actor_user_id AS "userId", event->'actor'->>'name' AS name
             FROM audit_events
            WHERE tenant_id = ?::uuid AND actor_user_id IS NOT NULL
              AND action IN (${list(actions.length)}) AND ${qmarks(pred.sql)}
            ORDER BY name LIMIT 200`,
          [tenantUuid, ...actions, ...pred.params],
        );
        const clients = await em.execute<{ name: string | null }[]>(
          `SELECT DISTINCT event->'target'->>'label' AS name
             FROM audit_events
            WHERE tenant_id = ?::uuid AND target_type IN (${list(CLIENT_TARGET_TYPES.length)})
              AND action IN (${list(actions.length)}) AND ${qmarks(pred.sql)}
            ORDER BY name LIMIT 100`,
          [tenantUuid, ...CLIENT_TARGET_TYPES, ...actions, ...pred.params],
        );
        const last = page.items.at(-1);
        return {
          enabled: true,
          items: page.items,
          nextCursor: page.more && last ? encodeCursor(last.seq) : null,
          people: people.map((p) => ({ userId: p.userId, name: cleanName(p.name) ?? "" })),
          clients: clients
            .map((c) => cleanName(c.name))
            .filter((n): n is string => n !== null)
            .map((n) => ({ id: n, name: n })),
          canRevealSpecial: grant.special,
        };
      });
    }),
);

interface MyAiActivityRequest {
  channel?: Query<"channel">;
  kind?: Query<"kind">;
  cursor?: Query<"cursor">;
  /** 1–50, default 50. */
  limit?: Query<number, "limit">;
}

/**
 * The caller's own AI activity (Connected apps): their connections, links, tool calls, approvals,
 * refusals and revokes in this academy. The person is always the caller; no permission beyond
 * membership is needed, and nobody else's row is ever read.
 */
export const myAiActivity = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/audit/ai-activity/mine" },
  async (req: MyAiActivityRequest): Promise<MyAiActivityPageWire> =>
    guard(async () => {
      const a = tenantCaller();
      const f: AiActivityFilter = { ...filterOf(req), person: a.userID, client: null };
      const before = cursorOf(req.cursor);
      if (!(await aiActivityDeps.flagOn(a))) return { enabled: false, items: [], nextCursor: null };
      const take = pageSize(req.limit);
      const grant = revealOf(a);
      return withTenant(await getOrm(), a, async (em) => {
        const page = await readRows(em, f, { from: null, to: null }, before, take, grant);
        // Every row is about the caller: their own name, never another's.
        for (const i of page.items) i.person = { userId: a.userID, name: await callerName(a) };
        const last = page.items.at(-1);
        return {
          enabled: true,
          items: page.items,
          nextCursor: page.more && last ? encodeCursor(last.seq) : null,
        };
      });
    }),
);

interface AiActivityExportRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  person?: string;
  client?: string;
  channel?: string;
  kind?: string;
  from?: string;
  to?: string;
}

/**
 * The academy's AI activity as CSV (`audit.view`, the same rows and redaction as the view, newest
 * first, at most 2,000). The export is audited once per Idempotency-Key: who, the filter words and
 * the row count, never a row.
 */
export const exportAiActivity = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/audit/ai-activity/export" },
  async (req: AiActivityExportRequest): Promise<AiActivityExportWire> =>
    guard(async () => {
      const a: Caller = tenantCaller();
      requirePermission(a, "audit.view", null);
      const f = filterOf(req);
      const range = rangeOf(req.from, req.to);
      if (!(await aiActivityDeps.flagOn(a)))
        throw coded.failedPrecondition(
          "audit_ai_activity_off",
          "AI activity isn't switched on for this academy",
        );
      const key = req.idempotencyKey?.trim() ?? "";
      if (!key)
        throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key is required");
      const grant = revealOf(a);
      const out = await withScope(await getOrm(), a, async (em, scope) => {
        const page = await readRows(em, f, range, null, AI_ACTIVITY_EXPORT_MAX, grant);
        await fillNames(
          em,
          fromPublicId("tenant", a.tenantID),
          scope.sql("scope_path", 1),
          page.items,
        );
        return page;
      });
      await auditRecorded.publish({
        version: 1,
        dedupeKey: `ai-activity-export:${a.userID}:${key}`,
        tenantId: a.tenantID,
        scopePath: a.grantedPaths[0] ?? "academy",
        actor: actorOf(a, await actorNames(a)),
        action: "ai_activity.exported",
        target: {
          type: "report",
          id: "ai_activity",
          label: "AI activity",
          athleteId: null,
          eventId: null,
          parent: null,
        },
        // The filter's words and the count only: never a row, a name or a client's name.
        changes: [
          { field: "rows", after: out.items.length, class: "internal" },
          { field: "truncated", after: out.more, class: "internal" },
          ...(f.kind ? [{ field: "kind", after: f.kind, class: "internal" }] : []),
          ...(f.channel ? [{ field: "channel", after: f.channel, class: "internal" }] : []),
          ...(f.person ? [{ field: "person", after: f.person, class: "internal" }] : []),
          ...(f.client ? [{ field: "clientFiltered", after: true, class: "internal" }] : []),
          ...(range.from ? [{ field: "from", after: range.from, class: "internal" }] : []),
          ...(range.to ? [{ field: "to", after: range.to, class: "internal" }] : []),
        ],
        reason: null,
        requestId: newPublicId("event"),
        idempotencyKey: key,
        ipHash: null,
        uaHash: null,
        occurredAt: new Date().toISOString(),
      });
      const day = new Date().toISOString().slice(0, 10);
      return {
        filename: `ai-activity-${day}.csv`,
        contentType: "text/csv",
        csv: aiActivityCsv(out.items),
        rows: out.items.length,
        truncated: out.more,
      };
    }),
);
