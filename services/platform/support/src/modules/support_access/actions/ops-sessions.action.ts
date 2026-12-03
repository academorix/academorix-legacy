// Academorix file contract:
// Purpose: support sessions in Ops action (ACA-2638, ACA-3951): the sessions list, what the academy sees, start a session, continue it in the console and export the log, part of the support_access module.
// Boundary: what ops-sessions.action declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, newPublicId, toPublicId, withGlobal } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { error as logError, info } from "encore.dev/log";
import { config, identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  isSessionMinutes,
  SESSION_LOG_DAYS,
  SESSION_LOG_LIMIT,
  SESSION_PAGES_LIMIT,
  sessionEndsAt,
  sessionsCsv,
  sessionState,
} from "#lib/support-sessions";
import { callerName } from "../../support/actions/caller-name";
import { recordAudit } from "../../support/functions/audit-publish.function";
import { capabilitiesOf, operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import {
  ImpersonationRequestRow,
  ImpersonationSessionRow,
  type ImpersonationSessionEntity,
} from "../../../database/entities/entities";
import { auditTarget } from "../services/lifecycle.service";
import { notifyGrantor } from "../services/notify.service";
import { getOrm } from "../../../database/orm";
import {
  effectiveStatus,
  isSpecialRoute,
  requireOperatorFlag,
} from "../../support/functions/policy.function";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import { anyGrantPrivileged } from "../../support/services/store.service";
import { logOperatorAction } from "../../operator_roster/services/trail.service";
import type {
  EnteredSessionWire,
  OperatorSessionDetailWire,
  OperatorSessionsWire,
  OperatorSessionWire,
  SessionLogExportWire,
  StartedSessionWire,
} from "../../support/functions/wire.function";

/*
 * Support sessions in Ops (ACA-2638, board OpsSupport, spec 046).
 *
 *   GET  /support/operator/sessions          the sessions of the last 30 days (Active / Ended / Expired)
 *   GET  /support/operator/sessions/:id      one session: what the academy sees and the pages opened
 *   POST /support/operator/sessions          start a session under an open grant (length + reason)
 *   POST /support/sessions/:id/resume        continue your own open session in the console (a token)
 *   POST /support/operator/sessions/export   the log as CSV, recorded in the operator trail (counts)
 *
 * A session still needs a Support Grant the member or academy owner gave: Ops picks an open grant,
 * never an academy without one. Starting adds a length (30 minutes, 1 hour or 4 hours, never past
 * the grant) and a reason the owner reads in the academy's audit log, and the grantor is told as
 * for any entry. Ops never holds the member's session token: the console asks for it with
 * `resume`, only for the operator's own open session, after a fresh second factor.
 *
 * HIGH (FIG-88): start, resume and export are refused with `support_ops_sessions_off` while the
 * platform flag `support.opsSessions` is off (OFF in production). The two reads are the operator's
 * own view of data the grants list and the access log already hold; special-category routes are
 * always redacted for operators.
 */

/** The refusal while `support.opsSessions` is off. */
const OPS_SESSIONS_OFF =
  "starting support sessions from Ops is off here: support.opsSessions is off";

/** Whether `support.opsSessions` is on in this environment (read per request). */
async function opsSessionsOn(): Promise<boolean> {
  return (await config.platformCapabilityFlag({ key: "support.opsSessions" })).on;
}

/** Refuse start, resume and export while the flag is off (asked after the operator gate). */
async function requireOpsSessions(): Promise<void> {
  if (!(await opsSessionsOn()))
    throw coded.failedPrecondition("support_ops_sessions_off", OPS_SESSIONS_OFF);
}

/** The sessions of the log window, newest first (failed entries are not sessions). */
async function recentSessions(now: Date): Promise<ImpersonationSessionEntity[]> {
  const since = new Date(now.getTime() - SESSION_LOG_DAYS * 86_400_000);
  return withGlobal(await getOrm(), (em) =>
    em.find(
      ImpersonationSessionRow,
      { startedAt: { $gte: since }, status: { $ne: "failed" } },
      { orderBy: { startedAt: "desc" }, limit: SESSION_LOG_LIMIT },
    ),
  );
}

/** How many requests were served in each session (counts only). */
async function pageCounts(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ session_id: string; n: string | number }[]>(
      `SELECT session_id::text AS session_id, count(*) AS n FROM impersonation_requests
        WHERE session_id = ANY(?::uuid[]) GROUP BY session_id`,
      [`{${ids.map((id) => fromPublicId("impersonationSession", id)).join(",")}}`],
    ),
  );
  for (const r of rows as { session_id: string; n: string | number }[])
    out.set(toPublicId("impersonationSession", r.session_id), Number(r.n));
  return out;
}

/** The academies' names (tenancy's summaries), keyed by id. */
async function academyNames(rows: ImpersonationSessionEntity[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((s) => s.tenantId as string | null).filter((t) => !!t))];
  if (ids.length === 0) return new Map();
  const { tenants } = await tenancy.tenantSummaries({ ids: ids as string[] });
  return new Map(tenants.map((t) => [t.id, t.name]));
}

/** The wire view of one session for operator `me`. */
function sessionWire(
  s: ImpersonationSessionEntity,
  me: string,
  names: Map<string, string>,
  pages: Map<string, number>,
  now: Date,
): OperatorSessionWire {
  const tenantId = (s.tenantId as string | null) ?? null;
  return {
    id: s.id as string,
    grantId: s.grantId as string,
    scope: s.grantKind === "account" ? "account" : "academy",
    tenantId,
    tenantName: tenantId ? (names.get(tenantId) ?? null) : null,
    operatorName: s.operatorName,
    mine: (s.operatorUserId as string) === me,
    memberName: s.memberName,
    reason: s.reason ?? null,
    startedFrom: s.startedFrom === "ops" ? "ops" : "console",
    special: s.special,
    startedAt: s.startedAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    endedAt: s.endedAt?.toISOString() ?? null,
    state: sessionState(
      { status: s.status, expiresAt: s.expiresAt, endReason: s.endReason ?? null },
      now,
    ),
    pages: pages.get(s.id as string) ?? 0,
  };
}

export const operatorSessions = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/sessions" },
  async (): Promise<OperatorSessionsWire> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const now = new Date();
      const rows = await recentSessions(now);
      const [names, pages, caps, on] = await Promise.all([
        academyNames(rows),
        pageCounts(rows.map((s) => s.id as string)),
        capabilitiesOf(a.userID),
        opsSessionsOn(),
      ]);
      return {
        sessions: rows.map((s) => sessionWire(s, a.userID, names, pages, now)),
        days: SESSION_LOG_DAYS,
        canStart: on && caps.includes("support"),
      };
    }),
);

export const operatorSession = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/sessions/:id" },
  async (req: { id: string }): Promise<OperatorSessionDetailWire> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      if (!req.id.startsWith("ims_"))
        throw coded.notFound("support_session_not_found", "support session not found");
      const orm = await getOrm();
      const s = await withGlobal(orm, (em) =>
        em.findOne(ImpersonationSessionRow, { id: req.id as never }),
      );
      if (!s || s.status === "failed")
        throw coded.notFound("support_session_not_found", "support session not found");
      const requests = await withGlobal(orm, (em) =>
        em.find(
          ImpersonationRequestRow,
          { sessionId: req.id as never },
          { orderBy: { startedAt: "desc" }, limit: SESSION_PAGES_LIMIT },
        ),
      );
      const now = new Date();
      const [names, pages] = await Promise.all([academyNames([s]), pageCounts([s.id as string])]);
      return {
        session: sessionWire(s, a.userID, names, pages, now),
        // Operators never hold `audit.reveal_special`: medical and safeguarding routes are
        // always shown as their service only, as in the family's activity view.
        pages: requests.map((r) => {
          const hide = isSpecialRoute(r.service, r.path);
          return {
            at: r.startedAt.toISOString(),
            method: r.method,
            route: hide ? `/${r.service}/…` : r.path,
            service: r.service,
            outcome: r.outcome ?? null,
            redacted: hide,
          };
        }),
      };
    }),
);

interface StartSessionRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The open grant to work under (from the open grants list). */
  grantId: string;
  /** 30, 60 or 240; the session never runs past the grant. */
  minutes: number;
  /** Why, 10–500 characters: the academy's owner reads it in the audit log. */
  reason: string;
}

/** The session row marked failed (its entry could not be recorded). */
async function failSession(sessionId: string): Promise<void> {
  await withGlobal(await getOrm(), (em) =>
    em.nativeUpdate(
      ImpersonationSessionRow,
      { id: sessionId as never },
      { status: "failed", endedAt: new Date(), endReason: "failed" },
    ),
  );
}

export const startOperatorSession = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/sessions", sensitive: true },
  async (req: StartSessionRequest): Promise<StartedSessionWire> =>
    guard(async () => {
      // As entering a grant: `support` and a fresh second factor; then the flag (HIGH, off in
      // production), so only someone who may start a session is told it is off.
      const a = await operatorWith("support", { stepUp: true });
      await requireOpsSessions();
      if (!isSessionMinutes(req.minutes))
        throw coded.invalidArgument(
          "support_session_minutes_invalid",
          "a support session lasts 30 minutes, 1 hour or 4 hours",
        );
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `startOperatorSession:${a.userID}:${req.grantId}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. operatorWith authorises above; the grant is re-read here.
          const g = await anyGrantPrivileged(req.grantId);
          if (!g) throw coded.notFound("support_grant_not_found", "support grant not found");
          if (effectiveStatus(g.status, g.expiresAt) !== "active")
            throw coded.failedPrecondition(
              "support_access_is_not_active",
              "support access is not active",
            );
          const sessionId = newPublicId("impersonationSession");
          const now = new Date();
          const expiresAt = sessionEndsAt(now, req.minutes as 30 | 60 | 240, g.expiresAt);
          // AuthData carries ids only (ACA-2952): the operator's name is read from identity, once.
          const operatorName = await callerName(a);
          await withGlobal(await getOrm(), async (em) => {
            em.create(ImpersonationSessionRow, {
              id: sessionId as never,
              grantId: g.id as never,
              grantKind: g.scope,
              tenantId: (g.scope === "academy" ? g.tenantId : null) as never,
              rootPath: g.scope === "academy" ? g.rootPath : null,
              operatorUserId: a.userID as never,
              operatorName,
              memberUserId: g.impersonatedUserId as never,
              memberName: g.impersonatedName,
              special: g.special,
              status: "active",
              startedAt: now,
              expiresAt,
              endedAt: null,
              endReason: null,
              reason,
              startedFrom: "ops",
            });
            await em.flush();
          });
          const body = `Started a ${req.minutes}-minute session ${sessionId} under ${g.scope} grant ${g.id} from Ops`;
          const target = auditTarget(g);
          if (!target) {
            // An account grant has no academy audit row: the trail is the only record, so a failed
            // trail write fails the start and the session just opened is marked failed.
            try {
              await logOperatorAction(a, null, "support_session.entered", `${body}: ${reason}`);
            } catch (e) {
              await failSession(sessionId);
              throw e;
            }
          } else {
            // The academy's audit row first (the owner reads the reason there), then the trail.
            await recordAudit(a, target.tenantId, {
              action: "support_session.entered",
              scopePath: target.scopePath,
              target: {
                type: "support_session",
                id: sessionId,
                label: g.impersonatedName,
                parent: { type: "support_grant", id: g.id },
              },
              changes: [
                {
                  field: "ends_at",
                  before: null,
                  after: expiresAt.toISOString(),
                  class: "public",
                },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
            await logOperatorAction(
              a,
              g.tenantId,
              "support_session.entered",
              `${body}: ${reason}`,
            ).catch((e: unknown) =>
              logError("support: session start not in the operator trail", {
                operator: a.userID,
                error: e instanceof Error ? e.name : "unknown",
              }),
            );
          }
          await notifyGrantor(g, "entered", { operatorName, sessionId, at: now });
          info("support: operator started a session from ops", {
            operator: a.userID,
            session: sessionId,
            minutes: req.minutes,
          });
          return {
            sessionId,
            grantId: g.id,
            tenantId: g.scope === "academy" ? g.tenantId : null,
            memberName: g.impersonatedName,
            expiresAt: expiresAt.toISOString(),
          };
        },
      );
    }),
);

export const resumeSupportSession = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/sessions/:id/resume",
    sensitive: true,
  },
  async (req: { id: string }): Promise<EnteredSessionWire> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      await requireOpsSessions();
      const s = req.id.startsWith("ims_")
        ? await withGlobal(await getOrm(), (em) =>
            em.findOne(ImpersonationSessionRow, { id: req.id as never }),
          )
        : null;
      // Only the operator's own session: anyone else's answers as if it did not exist.
      if (!s || (s.operatorUserId as string) !== a.userID)
        throw coded.notFound("support_session_not_found", "support session not found");
      const g = await anyGrantPrivileged(s.grantId as string);
      if (
        s.status !== "active" ||
        !(s.expiresAt.getTime() > Date.now()) ||
        !g ||
        effectiveStatus(g.status, g.expiresAt) !== "active"
      )
        throw coded.failedPrecondition(
          "support_session_has_ended",
          "This support session has ended. Start a new one from the grant.",
        );
      const { token } = await identity.impersonate({
        userId: g.impersonatedUserId,
        tenantId: g.scope === "academy" ? g.tenantId : null,
        impersonationId: s.id as string,
        expiresAt: s.expiresAt.toISOString(),
      });
      await continued(a, s);
      return {
        sessionId: s.id as string,
        token,
        expiresAt: s.expiresAt.toISOString(),
        grantId: g.id,
        memberName: g.impersonatedName,
      };
    }),
);

/** The trail row of a continued session (logged, never thrown: the session is already recorded). */
async function continued(a: AuthData, s: ImpersonationSessionEntity): Promise<void> {
  await logOperatorAction(
    a,
    (s.tenantId as string | null) ?? null,
    "support_session.continued",
    `Continued session ${s.id as string} in the console`,
  ).catch((e: unknown) =>
    logError("support: session continue not in the operator trail", {
      operator: a.userID,
      error: e instanceof Error ? e.name : "unknown",
    }),
  );
}

export const exportOperatorSessions = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/sessions/export" },
  async (): Promise<SessionLogExportWire> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      await requireOpsSessions();
      const now = new Date();
      const rows = await recentSessions(now);
      const [names, pages] = await Promise.all([
        academyNames(rows),
        pageCounts(rows.map((s) => s.id as string)),
      ]);
      const sessions = rows.map((s) => sessionWire(s, a.userID, names, pages, now));
      // Audited with counts, never values (ui.md 5g.7): the trail row before the file leaves.
      await logOperatorAction(
        a,
        null,
        "support_sessions.exported",
        `Exported the support session log: ${sessions.length} sessions, last ${SESSION_LOG_DAYS} days`,
      );
      const csv = sessionsCsv(
        sessions.map((s) => ({
          academy: s.tenantName ?? (s.scope === "account" ? "Account" : (s.tenantId ?? "")),
          operator: s.operatorName,
          member: s.memberName,
          reason: s.reason ?? "",
          startedAt: s.startedAt,
          endsAt: s.endedAt ?? s.expiresAt,
          state: s.state,
          pages: s.pages,
        })),
      );
      return {
        csv,
        count: sessions.length,
        fileName: `support-sessions-${now.toISOString().slice(0, 10)}.csv`,
      };
    }),
);
