import { newPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { identity, notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  OperatorRosterRow,
  SupportTicketMessageRow,
  SupportTicketRow,
} from "../../../database/entities/entities";
import { fileRequestsOf } from "../services/file-request-store.service";
import { getOrm } from "../../../database/orm";
import {
  refuseInsideSession,
  requireOperatorFlag,
  rootPathOf,
  seesAcademyGrants,
} from "../functions/policy.function";
import { withPrivileged } from "../services/store.service";
import {
  isTicketStatus,
  replyNotice,
  seesTicket,
  statusAfterMessage,
  statusAfterResolve,
  validMessage,
  type TicketAuthor,
} from "../../help_desk/functions/ticket-policy.function";
import { logOperatorActionQuietly } from "../../operator_roster/services/trail.service";
import type {
  OperatorTicketWire,
  SupportFileRequestWire,
  SupportTicketDetailWire,
  SupportTicketMessageWire,
  SupportTicketSummaryWire,
} from "../functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { callerName } from "./caller-name";

/*
 * Support Ticket lifecycle (row 2.50 / gap audit G.14).
 *
 * Member side (tenant from AuthData, every read and write through withTenant):
 *   GET  /support/tickets                    own tickets; owners / admins see the academy's
 *   GET  /support/tickets/:id                ticket + thread (not_found outside visibility)
 *   POST /support/tickets/:id/messages       reply; reopens a waiting / resolved ticket
 *   PUT  /support/tickets/:id/close          idempotent; audited with ids only
 *   (on another member's ticket both need settings.tenant.edit at the academy's root; the filer
 *   always acts on their own)
 *
 * Operator side (Operator Flag + second factor + roster `support`; anyone else not_found).
 * These are the platform's explicitly privileged cross-academy reads (like the open-grants
 * list) and go through `withPrivileged`; writes go back through withTenant(ticket's academy):
 *   GET  /support/operator/tickets           the queue (filter by status)
 *   GET  /support/operator/tickets/:id       ticket + thread
 *   POST /support/operator/tickets/:id/messages  reply → waiting_on_member + inbox intent
 *   PUT  /support/operator/tickets/:id/resolve   → resolved (idempotent, audited)
 * File requests inside a ticket (ask, send, the operator's signed link): file-requests.ts.
 *
 * Bodies are free text (PII possible): never logged, never audited, never in a notification.
 */

type Ticket = {
  id: string;
  tenantId: string;
  userId: string;
  status: string;
  category: string;
  surface: string;
  route: string;
  message: string;
  screenshotRef: string | null;
  appVersion: string;
  locale: string;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
};

const asTicket = (r: unknown): Ticket => r as Ticket;
const LIST_MAX = 100;

function summary(t: Ticket, viewerUserId: string | null): SupportTicketSummaryWire {
  const open = t.status !== "closed";
  return {
    id: t.id,
    status: t.status,
    category: t.category,
    surface: t.surface,
    route: t.route,
    preview: t.message.slice(0, 120),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    closedAt: t.closedAt?.toISOString() ?? null,
    mine: viewerUserId !== null && t.userId === viewerUserId,
    can: { reply: open, close: open },
  };
}

function operatorRow(t: Ticket): OperatorTicketWire {
  return {
    ...summary(t, null),
    tenantId: t.tenantId,
    userId: t.userId,
    appVersion: t.appVersion,
    locale: t.locale,
  };
}

export async function thread(em: EntityManager, t: Ticket): Promise<SupportTicketMessageWire[]> {
  const rows = (await em.find(
    SupportTicketMessageRow,
    { ticketId: t.id as never },
    { orderBy: { createdAt: "asc" }, filters: { tenant: false } },
  )) as unknown as {
    id: string;
    authorKind: string;
    authorName: string;
    body: string;
    fileRefs: string[];
    createdAt: Date;
  }[];
  return [
    {
      id: t.id,
      authorKind: "member",
      authorName: "",
      body: t.message,
      fileRefs: t.screenshotRef ? [t.screenshotRef] : [],
      createdAt: t.createdAt.toISOString(),
    },
    ...rows.map((m) => ({
      id: m.id,
      authorKind: m.authorKind as TicketAuthor,
      authorName: m.authorName,
      body: m.body,
      fileRefs: m.fileRefs ?? [],
      createdAt: m.createdAt.toISOString(),
    })),
  ];
}

function parseCursor(cursor: string | undefined): Date | null {
  if (!cursor) return null;
  const d = new Date(cursor);
  if (Number.isNaN(d.getTime()))
    throw coded.invalidArgument("support_invalid_cursor", "invalid cursor");
  return d;
}

function page<T extends { updatedAt: Date }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? items[items.length - 1]!.updatedAt.toISOString() : null;
  return { items, nextCursor };
}

/** The caller's visible ticket, or `not_found` (cross-tenant and invisible look the same). */
export async function visibleTicket(em: EntityManager, a: AuthData, id: string): Promise<Ticket> {
  if (!id.startsWith("stk_"))
    throw coded.notFound("support_request_not_found", "support request not found");
  const row = await em.findOne(SupportTicketRow, { id: id as never });
  const t = row ? asTicket(row) : null;
  if (!t || !seesTicket(a, t.userId))
    throw coded.notFound("support_request_not_found", "support request not found");
  return t;
}

/**
 * Acting on a ticket that is not the caller's own (a reply, a close, a requested file sent) is
 * managing the academy's support: there is no support management permission, so it needs the
 * academy-wide settings permission at the academy's root (ACA-2451, CTO 28 Nov). Seeing the ticket
 * (owner or admin at any node) is not enough: an owner or admin of one branch only is refused. The
 * filer always acts on their own ticket.
 */
export function requireActOnTicket(a: AuthData, t: Pick<Ticket, "userId">): void {
  if (t.userId === a.userID) return;
  requirePermission(a, "settings.tenant.edit", rootPathOf(a.grantedPaths));
}

export async function announceTicket(a: AuthData, id: string): Promise<void> {
  await announce(
    recordChanged.publish(
      recordChange(a.tenantID!, rootPathOf(a.grantedPaths) ?? "", "support_ticket", id, "update"),
    ),
  );
}

// --- Member side ---------------------------------------------------------------------------------

export const listTickets = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/tickets" },
  async (req: {
    status?: Query<string>;
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<{ items: SupportTicketSummaryWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      refuseInsideSession(a);
      if (req.status && !isTicketStatus(req.status))
        throw coded.invalidArgument("support_unknown_status", "unknown status");
      const limit = Math.max(1, Math.min(LIST_MAX, req.limit ?? 50));
      const before = parseCursor(req.cursor);
      const rows = await withTenant(await getOrm(), a, (em) => {
        const where: Record<string, unknown> = {};
        // Owners / admins see the academy's tickets; everyone else only their own.
        if (!seesAcademyGrants(a)) where.userId = a.userID;
        if (req.status) where.status = req.status;
        if (before) where.updatedAt = { $lt: before };
        return em.find(SupportTicketRow, where, {
          orderBy: { updatedAt: "desc" },
          limit: limit + 1,
        });
      });
      const p = page(rows.map(asTicket), limit);
      return { items: p.items.map((t) => summary(t, a.userID)), nextCursor: p.nextCursor };
    }),
);

/** Input checks of `getTicket`: the generated wrapper runs them after the permission check. */
export function prepareGetTicket(a: ActionContext["a"], _req: { id: string }) {
  refuseInsideSession(a);
}

/** The body of `getTicket`: the generated wrapper does the session, the permission, the transaction. */
export async function getTicketHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _prepared: ReturnType<typeof prepareGetTicket>,
): Promise<SupportTicketDetailWire> {
  const t = await visibleTicket(em, a, req.id);
  return {
    ticket: summary(t, a.userID),
    messages: await thread(em, t),
    fileRequests: await fileRequestsOf(em, t.id),
  };
}

interface PostMessageRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  body: string;
  /** platform/files ids (`fil_…`), at most 5. */
  fileRefs?: string[] | null;
}

export const postTicketMessage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/tickets/:id/messages",
  },
  async (req: PostMessageRequest): Promise<SupportTicketMessageWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseInsideSession(a);
      const msg = validMessage(req.body, req.fileRefs);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `ticketMessage:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const id = newPublicId("supportTicketMessage");
          const now = new Date();
          await withTenant(await getOrm(), a, async (em) => {
            const t = await visibleTicket(em, a, req.id);
            requireActOnTicket(a, t);
            const status = statusAfterMessage(t.status, "member");
            em.create(SupportTicketMessageRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              ticketId: t.id as never,
              authorKind: "member",
              authorUserId: a.userID as never,
              authorName: await callerName(a),
              body: msg.body,
              fileRefs: msg.fileRefs,
              createdAt: now,
            });
            await em.nativeUpdate(
              SupportTicketRow,
              { id: t.id as never },
              { status, updatedAt: now },
            );
            await em.flush();
          });
          await announceTicket(a, req.id);
          return {
            id,
            authorKind: "member" as const,
            authorName: await callerName(a),
            body: msg.body,
            fileRefs: msg.fileRefs,
            createdAt: now.toISOString(),
          };
        },
      );
    }),
);

export const closeTicket = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/support/tickets/:id/close" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<SupportTicketSummaryWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseInsideSession(a);
      const now = new Date();
      const { t, changed, messages } = await withTenant(await getOrm(), a, async (em) => {
        const found = await visibleTicket(em, a, req.id);
        requireActOnTicket(a, found);
        // PUT: closing a closed ticket is a no-op 200.
        if (found.status === "closed") return { t: found, changed: false, messages: 0 };
        await em.nativeUpdate(
          SupportTicketRow,
          { id: found.id as never },
          { status: "closed", updatedAt: now, closedAt: now },
        );
        return {
          t: { ...found, status: "closed", updatedAt: now, closedAt: now },
          changed: true,
          messages: await em.count(SupportTicketMessageRow, { ticketId: found.id as never }),
        };
      });
      if (changed) {
        await recordAudit(a, a.tenantID!, {
          action: "support_ticket.closed",
          scopePath: rootPathOf(a.grantedPaths) ?? "",
          target: { type: "support_ticket", id: t.id },
          // Ids and counts only: never the message bodies.
          changes: [
            { field: "status", after: "closed", class: "public" },
            { field: "messages", after: messages, class: "public" },
          ],
          idempotencyKey: req.idempotencyKey,
          dedupeKey: `support-ticket:${t.id}:closed`,
        });
        await announceTicket(a, t.id);
      }
      return summary(t, a.userID);
    }),
);

// --- Operator side -------------------------------------------------------------------------------

/** Operator Flag + second factor + roster `support`; anyone else gets `not_found`. */
export async function requireSupportOperator(): Promise<AuthData> {
  const a = caller();
  requireOperatorFlag(a);
  const roster = await withGlobal(await getOrm(), (em) =>
    em.findOne(OperatorRosterRow, { userId: a.userID as never }),
  );
  if (!roster?.capabilities.includes("support"))
    throw coded.notFound("support_not_found", "not found");
  return a;
}

export async function privilegedTicket(id: string): Promise<Ticket> {
  if (!id.startsWith("stk_"))
    throw coded.notFound("support_request_not_found", "support request not found");
  const row = await withPrivileged((em) =>
    em.findOne(SupportTicketRow, { id: id as never }, { filters: { tenant: false } }),
  );
  if (!row) throw coded.notFound("support_request_not_found", "support request not found");
  return asTicket(row);
}

export const operatorTickets = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/tickets" },
  async (req: {
    status?: Query<string>;
    /**
     * One academy's tickets only (`ten_…`): the Ops workbench reads them all, page by page. A
     * target the operator names, never the caller's own academy (that comes from the session).
     */
    academy?: Query<string>;
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<{ items: OperatorTicketWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = await requireSupportOperator();
      if (req.status && !isTicketStatus(req.status))
        throw coded.invalidArgument("support_unknown_status", "unknown status");
      if (req.academy && !tryFromPublicId("tenant", req.academy))
        throw coded.invalidArgument("support_invalid_tenant", "invalid academy id");
      const limit = Math.max(1, Math.min(LIST_MAX, req.limit ?? 50));
      const before = parseCursor(req.cursor);
      const rows = await withPrivileged((em) => {
        const where: Record<string, unknown> = {};
        if (req.status) where.status = req.status;
        if (req.academy) where.tenantId = req.academy;
        if (before) where.updatedAt = { $lt: before };
        return em.find(SupportTicketRow, where, {
          orderBy: { updatedAt: "desc" },
          limit: limit + 1,
          filters: { tenant: false },
        });
      });
      const p = page(rows.map(asTicket), limit);
      info("support: operator listed tickets", { operator: a.userID, count: p.items.length });
      return { items: p.items.map(operatorRow), nextCursor: p.nextCursor };
    }),
);

export const operatorTicket = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tickets/:id",
    sensitive: true,
  },
  async (req: {
    id: string;
  }): Promise<{
    ticket: OperatorTicketWire;
    messages: SupportTicketMessageWire[];
    /** Files asked for in this thread (ACA-949), oldest first. */
    fileRequests: SupportFileRequestWire[];
  }> =>
    guard(async () => {
      await requireSupportOperator();
      const t = await privilegedTicket(req.id);
      const { messages, fileRequests } = await withTenant(
        await getOrm(),
        { tenantID: t.tenantId },
        async (em) => ({
          messages: await thread(em, t),
          fileRequests: await fileRequestsOf(em, t.id),
        }),
      );
      return { ticket: operatorRow(t), messages, fileRequests };
    }),
);

export const operatorReply = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tickets/:id/messages",
  },
  async (req: PostMessageRequest): Promise<SupportTicketMessageWire> =>
    guard(async () => {
      const a = await requireSupportOperator();
      const msg = validMessage(req.body, req.fileRefs);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `operatorReply:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const t = await privilegedTicket(req.id);
          const status = statusAfterMessage(t.status, "operator");
          const id = newPublicId("supportTicketMessage");
          const now = new Date();
          await withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
            em.create(SupportTicketMessageRow, {
              id: id as never,
              tenantId: t.tenantId as never,
              ticketId: t.id as never,
              authorKind: "operator",
              authorUserId: a.userID as never,
              authorName: await callerName(a),
              body: msg.body,
              fileRefs: msg.fileRefs,
              createdAt: now,
            });
            await em.nativeUpdate(
              SupportTicketRow,
              { id: t.id as never },
              { status, updatedAt: now, assigneeUserId: a.userID as never },
            );
            await em.flush();
          });
          // The operator trail: that a reply was sent (ids only, never the text).
          await logOperatorActionQuietly(
            a,
            t.tenantId,
            "support_ticket.replied",
            `Replied to ${t.id}`,
          );
          await notifyReply(t, id);
          return {
            id,
            authorKind: "operator" as const,
            authorName: await callerName(a),
            body: msg.body,
            fileRefs: msg.fileRefs,
            createdAt: now.toISOString(),
          };
        },
      );
    }),
);

export const operatorResolveTicket = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tickets/:id/resolve",
  },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<OperatorTicketWire> =>
    guard(async () => {
      const a = await requireSupportOperator();
      const t = await privilegedTicket(req.id);
      if (t.status === "resolved") return operatorRow(t);
      const status = statusAfterResolve(t.status);
      const now = new Date();
      await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
        em.nativeUpdate(SupportTicketRow, { id: t.id as never }, { status, updatedAt: now }),
      );
      await recordAudit(a, t.tenantId, {
        action: "support_ticket.resolved",
        scopePath: "",
        target: { type: "support_ticket", id: t.id },
        changes: [{ field: "status", before: t.status, after: status, class: "public" }],
        idempotencyKey: req.idempotencyKey,
        dedupeKey: `support-ticket:${t.id}:resolved:${now.getTime()}`,
      });
      await logOperatorActionQuietly(a, t.tenantId, "support_ticket.resolved", `Resolved ${t.id}`, {
        key: "status",
        before: t.status,
        after: status,
      });
      return operatorRow({ ...t, status, updatedAt: now });
    }),
);

/** The member's inbox gets `account.support_ticket_replied` — the request id, never the body. */
export async function notifyReply(t: Ticket, messageId: string): Promise<void> {
  try {
    let locale: string | null = null;
    try {
      const { contacts } = await identity.supportContacts({ userIds: [t.userId] });
      locale = contacts[0]?.locale ?? null;
    } catch {
      // Locale is a nicety; fall back to English.
    }
    const n = replyNotice(locale, t.id);
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "account",
            kind: "support_ticket_replied",
            dedupeKey: `support-ticket:${t.id}:reply:${messageId}`,
            recipientUserId: t.userId,
            athleteId: null,
            title: n.title,
            body: n.body,
            data: { ticketId: t.id },
          },
        ],
      },
      { authData: authAs({ tenantID: t.tenantId, name: "Academorix support" }) },
    );
  } catch (e) {
    // Best effort: the reply is saved; the member still sees it in "My requests".
    warn("support: ticket reply notice not delivered", {
      ticket: t.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
