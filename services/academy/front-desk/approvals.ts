import {
  APPROVAL_KINDS,
  APPROVAL_KIND_ORDER,
  DOCUMENT_TYPES,
  checkApprovalDecision,
  countApprovals,
  formatMoney,
  isApprovalOverdue,
  isWithin,
  parseApprovalId,
  sortApprovals,
  type ApprovalKind,
  type DocumentType,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { AcademorixPermission } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { commerce, people, scheduling } from "~encore/clients";

import {
  invoiceChanged,
  refundChanged,
  type RefundChangedV1,
  type InvoiceChangedV1,
} from "../../money/commerce/events";
import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { announce, recordChange } from "../../lib/realtime/changes";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import {
  documentChanged,
  transferChanged,
  type TransferChangedV1,
  type DocumentChangedV1,
} from "../people/events";
import { recordAudit } from "./audit-publish";
import { recordChanged } from "../../platform/live/events";
import { idempotencyStore } from "./cache";
import { ApprovalRow, InvoiceRefRow, type Approval } from "./entities";
import { getOrm } from "./orm";
import type { ApprovalInboxWire, ApprovalWire, DecideApprovalResultWire } from "./wire";

/*
 * The approvals inbox (M9): ONE list of pending decisions across modules. A read model —
 * refunds (commerce `refund-changed`), transfers (people `transfer-changed`) and documents
 * (people `document-changed`) arrive as events; playing-up, discount and leave requests are
 * raised here. A decision calls the owning service (people, commerce's wallet credit,
 * scheduling's staff busy blocks), which runs its own checks; one failure never blocks the others.
 */

const DAY = 86_400_000;

/** Who decides each kind — the owning module's permission. */
const DECIDE: Record<ApprovalKind, AcademorixPermission> = {
  refund: "invoices.refund",
  transfer: "transfers.approve",
  playing_up: "athletes.override_age",
  discount: "discounts.manage",
  document: "documents.manage",
  leave: "leave.approve",
};
const DECIDER_COPY: Record<ApprovalKind, string> = {
  refund: "Finance, owners and admins approve refunds",
  transfer: "Owners, admins and branch managers approve transfers",
  playing_up: "Only owners and admins can let an athlete play up",
  discount: "Finance, owners and admins decide discounts",
  document: "Your role can't verify documents",
  leave: "Owners, admins and branch managers approve leave",
};

/** Whether the caller may see a kind at all (read permission in the owning module). */
function seesKind(a: AuthData, kind: ApprovalKind): boolean {
  switch (kind) {
    case "refund":
      return can(a, "refunds.request", null);
    case "transfer":
    case "document":
      return can(a, "athletes.view", null);
    case "playing_up":
      return true;
    case "discount":
      return can(a, "orders.manage", null) || can(a, "discounts.manage", null);
    case "leave":
      return can(a, "leave.approve", null) || can(a, "reception.use", null);
  }
}

const inGrants = (a: AuthData, path: string | null | undefined) =>
  !path || a.grantedPaths.some((g) => isWithin(path, g));

function approvalView(a: AuthData, r: Approval, now: Date): ApprovalWire {
  const kind = r.kind as ApprovalKind;
  const decide = can(a, DECIDE[kind], r.scopePath ?? null);
  return {
    id: r.id,
    kind,
    sourceId: r.sourceId,
    title: r.title,
    summary: r.summary,
    requestedByName: r.requestedByName,
    requestedAt: r.requestedAt.toISOString(),
    amount: r.amount ?? null,
    athlete: r.athlete ?? null,
    href: r.href,
    overdue: isApprovalOverdue(kind, r.requestedAt.toISOString(), now),
    priority: r.priority as "high" | "normal",
    can: decide ? { decide: true, blocker: null } : { decide: false, blocker: DECIDER_COPY[kind] },
    noteRequiredToReject: kind !== "leave",
  };
}

async function visibleRows(em: EntityManager, a: AuthData) {
  const rows = await em.find(ApprovalRow, { status: "pending" }, { limit: 1000 });
  return rows.filter(
    (r) => seesKind(a, r.kind as ApprovalKind) && inGrants(a, r.scopePath ?? null),
  );
}

/** For the reception board's badge. */
export async function pendingApprovalCount(a: AuthData & { tenantID: string }): Promise<number> {
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => (await visibleRows(em, a)).length);
}

/** Everything waiting for a decision the caller can see. `approvals.view`. */
export const approvals = api(
  { expose: true, auth: true, method: "GET", path: "/front-desk/approvals" },
  async (q: { kind?: Query<"kind"> }): Promise<ApprovalInboxWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "approvals.view", null);
      const orm = await getOrm();
      const now = new Date();
      return withTenant(orm, a, async (em) => {
        const rows = sortApprovals(
          (await visibleRows(em, a)).map((r) => approvalView(a, r, now)) as (ApprovalWire & {
            priority: "high" | "normal";
          })[],
        );
        const counts = countApprovals(rows as unknown as Parameters<typeof countApprovals>[0]);
        return {
          rows: q.kind ? rows.filter((r) => r.kind === q.kind) : rows,
          counts,
          hiddenKinds: APPROVAL_KIND_ORDER.filter((k) => !seesKind(a, k)),
        };
      });
    }),
);

interface RaiseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  kind: string;
  reason: string;
  /** playing_up */
  athleteId?: string;
  athleteName?: string;
  teamId?: string;
  teamName?: string;
  scopePath?: string;
  /** discount */
  payerUserId?: string;
  payerName?: string;
  amountMinor?: number;
  currency?: string;
  /** leave */
  staffName?: string;
  from?: string;
  until?: string;
}

/**
 * Raise a playing-up, discount or leave request. Any console role may ask; the inbox shows it
 * to whoever decides it, and approving applies it in the owning module.
 */
export const raiseApprovalRequest = api(
  { expose: true, auth: true, method: "POST", path: "/front-desk/approvals/requests" },
  async (req: RaiseRequest): Promise<ApprovalWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!a.grants.some((g) => g.role !== "guardian" && g.role !== "athlete"))
        throw APIError.permissionDenied("only academy staff raise requests");
      const reason = req.reason?.trim();
      if (!reason) throw APIError.invalidArgument("say why");
      const base = {
        title: "",
        summary: reason,
        athlete: null as { id: string; name: string } | null,
        amount: null as { amountMinor: number; currency: string } | null,
        href: "/",
        payload: {} as Record<string, string | number | null>,
        scopePath: null as string | null,
      };
      if (req.kind === "playing_up") {
        if (!req.athleteId || !req.teamId)
          throw APIError.invalidArgument("choose the athlete and the older team");
        Object.assign(base, {
          title: `Play up · ${req.athleteName ?? "Athlete"}`,
          summary: `→ ${req.teamName ?? "older team"} · ${reason}`,
          athlete: { id: req.athleteId, name: req.athleteName ?? "Athlete" },
          href: `/people/athletes/${req.athleteId}`,
          payload: { athleteId: req.athleteId, teamId: req.teamId },
          scopePath:
            req.scopePath && a.grantedPaths.some((g) => isWithin(req.scopePath!, g))
              ? req.scopePath
              : null,
        });
      } else if (req.kind === "discount") {
        if (!req.payerUserId || !req.amountMinor || req.amountMinor < 1 || !req.currency)
          throw APIError.invalidArgument("give the family and the amount off");
        const amount = { amountMinor: req.amountMinor, currency: req.currency };
        // The approver reads the title, and approving credits payerUserId: name it from people
        // (this tenant's guardians), never from the client's payerName.
        const { users } = await people.billingNames({ athleteIds: [], userIds: [req.payerUserId] });
        const payer = users.find((u) => u.userId === req.payerUserId);
        if (!payer) throw APIError.notFound("that family isn't a payer in this academy");
        Object.assign(base, {
          title: `Discount ${formatMoney(amount)} · ${payer.name || "Family"}`,
          amount,
          href: "/commerce/discounts",
          payload: { payerUserId: req.payerUserId },
        });
      } else if (req.kind === "leave") {
        if (!req.from || !req.until || req.until < req.from)
          throw APIError.invalidArgument("give the leave dates");
        Object.assign(base, {
          title: `Leave · ${req.staffName ?? a.displayName}`,
          summary: `${req.from} → ${req.until} · ${reason}`,
          href: "/people/staff",
          payload: { from: req.from, until: req.until },
        });
      } else throw APIError.invalidArgument("kind is playing_up | discount | leave");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "raiseApprovalRequest", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const sourceId = newPublicId("approvalRequest");
          const result = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const r = em.create(ApprovalRow, {
              id: `${req.kind}:${sourceId}`,
              tenantId: a.tenantID as never,
              kind: req.kind,
              sourceId,
              origin: "desk",
              scopePath: base.scopePath,
              status: "pending",
              title: base.title,
              summary: base.summary,
              requestedBy: a.userID,
              requestedByName: a.displayName,
              requestedAt: now,
              amount: base.amount,
              athlete: base.athlete,
              href: base.href,
              priority: "normal",
              payload: base.payload,
              decidedBy: null,
              decidedAt: null,
              note: null,
              updatedAt: now,
            });
            await em.flush();
            return { view: approvalView(a, r, now), scopePath: base.scopePath, id: r.id };
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                result.scopePath ?? a.grantedPaths[0] ?? "",
                "approval",
                result.id,
                "create",
              ),
            ),
          );
          return result.view;
        },
      );
    }),
);

async function decideOne(
  a: AuthData & { tenantID: string },
  id: string,
  approve: boolean,
  note: string | null,
  key: string,
): Promise<{ id: string; scopePath: string }> {
  const parsed = parseApprovalId(id);
  if (!parsed) throw APIError.invalidArgument("unknown approval");
  const orm = await getOrm();
  const row = await withTenant(orm, a, async (em) => {
    const r = await em.findOne(ApprovalRow, { id, status: "pending" });
    if (!r || !seesKind(a, parsed.kind) || !inGrants(a, r.scopePath ?? null))
      throw APIError.notFound("this request was already decided or withdrawn");
    return r;
  });
  const view = approvalView(a, row, new Date());
  const why = checkApprovalDecision(view, approve, note);
  if (why) throw view.can.decide ? APIError.invalidArgument(why) : APIError.permissionDenied(why);
  const k = `${key}:${id}`;
  const src = parsed.sourceId;
  switch (parsed.kind) {
    case "refund": {
      const r = await commerce.decideRefunds({
        idempotencyKey: k,
        refundIds: [src],
        approve,
        note,
      });
      if (r.failed.length) throw APIError.failedPrecondition(r.failed[0]!.message);
      break;
    }
    case "transfer":
      await people.decideTransfer({
        idempotencyKey: k,
        transferId: src,
        decision: approve ? "approve" : "reject",
        ...(note ? { note } : {}),
      });
      break;
    case "document":
      if (approve) await people.verifyDocument({ idempotencyKey: k, documentId: src });
      else
        await people.rejectDocument({
          idempotencyKey: k,
          documentId: src,
          reason: note?.trim() || "Returned by the front desk — please upload a new copy",
        });
      break;
    case "playing_up":
      if (approve)
        // The M2 override itself: owner / admin only, checked again by people.
        await people.enrollAthlete({
          idempotencyKey: k,
          athleteId: String(row.payload.athleteId),
          teamId: String(row.payload.teamId),
          ageOverride: true,
        });
      break;
    case "discount":
      // The discount lands as a promo credit lot in the family's wallet; commerce applies wallet
      // credit to their invoices and checks `wallet.adjust` + audits on its side.
      if (approve) {
        if (!row.amount || !row.payload.payerUserId)
          throw APIError.failedPrecondition("this request has no family or amount to credit");
        await commerce.adjustWallet({
          idempotencyKey: k,
          payerUserId: String(row.payload.payerUserId),
          amountMinor: row.amount.amountMinor,
          currency: row.amount.currency,
          source: "promo",
          reason: `Approved discount: ${row.summary}`.slice(0, 500),
        });
      }
      break;
    case "leave":
      // Leave blocks the requester's staff calendar in scheduling for the whole days asked.
      if (approve) {
        if (!row.requestedBy) throw APIError.failedPrecondition("this request has no requester");
        await scheduling.recordStaffLeave({
          userId: row.requestedBy,
          from: String(row.payload.from),
          until: String(row.payload.until),
        });
      }
      break;
  }
  await withTenant(orm, a, async (em) => {
    await lockApproval(em, id);
    const r = await em.findOne(ApprovalRow, { id });
    if (!r) return;
    r.status = "closed";
    r.decidedBy = a.userID;
    r.decidedAt = new Date();
    r.note = note;
    r.updatedAt = new Date();
    r.payload = { ...r.payload, outcome: approve ? "approved" : "declined" };
    await em.flush();
  });
  await recordAudit(a, a.tenantID, {
    action: "approval_request.decided",
    scopePath: row.scopePath ?? a.grantedPaths[0] ?? "root",
    target: { type: "approval_request", id, label: APPROVAL_KINDS[parsed.kind].label },
    changes: [{ field: "outcome", after: approve ? "approved" : "declined", class: "public" }],
    reason: note,
    idempotencyKey: k,
  });
  return { id, scopePath: row.scopePath ?? a.grantedPaths[0] ?? "root" };
}

/** Decide up to 50 requests; each through its owning module. `approvals.view`. */
export const decideApprovals = api(
  { expose: true, auth: true, method: "POST", path: "/front-desk/approvals/decide" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    approvalIds: string[];
    approve: boolean;
    note?: string | null;
  }): Promise<DecideApprovalResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "approvals.view", null);
      if (!req.approvalIds.length) throw APIError.invalidArgument("select at least one request");
      if (req.approvalIds.length > 50) throw APIError.invalidArgument("at most 50 at a time");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "decideApprovals", key: req.idempotencyKey },
        async () => {
          const ok: string[] = [];
          const failed: { id: string; message: string }[] = [];
          const decided: { id: string; scopePath: string }[] = [];
          for (const id of req.approvalIds)
            try {
              const result = await decideOne(
                a,
                id,
                req.approve,
                req.note?.trim() || null,
                req.idempotencyKey,
              );
              decided.push(result);
              ok.push(id);
            } catch (e) {
              failed.push({ id, message: e instanceof Error ? e.message : String(e) });
            }
          // Publish one message per decided approval
          for (const { id, scopePath } of decided) {
            await announce(
              recordChanged.publish(recordChange(a.tenantID, scopePath, "approval", id, "update")),
            );
          }
          return { ok, failed };
        },
      );
    }),
);

// --- the read model: owners' events ------------------------------------------------------------

/** Serialise every writer of one approval row (released at commit); take it BEFORE reading the row. */
export async function lockApproval(em: EntityManager, id: string) {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `front-desk:approval:${id}`,
  ]);
}

async function upsert(
  tenantId: string,
  id: string,
  pending: boolean,
  fill: () => Omit<
    Approval,
    "id" | "tenantId" | "status" | "decidedBy" | "decidedAt" | "note" | "updatedAt"
  >,
  skip?: (row: Approval | null) => boolean,
) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // Pub/sub is at-least-once and staff decide concurrently: serialise per approval so a delivery
    // never writes back a stale read, and re-check `skip` against the row as it is under the lock.
    await lockApproval(em, id);
    const r = await em.findOne(ApprovalRow, { id });
    if (skip?.(r)) return;
    const now = new Date();
    if (!r) {
      if (!pending) return;
      em.create(ApprovalRow, {
        ...fill(),
        id,
        tenantId: tenantId as never,
        status: "pending",
        decidedBy: null,
        decidedAt: null,
        note: null,
        updatedAt: now,
      });
    } else {
      Object.assign(r, fill());
      r.status = pending ? "pending" : "closed";
      r.updatedAt = now;
    }
    await em.flush();
  });
}

export async function onRefundChanged(m: RefundChangedV1): Promise<void> {
  // A failed card refund (S.77) waits here too: approving credits the family's wallet instead,
  // declining closes it (settled outside the app). A redelivered event never reopens a decision.
  // The outbox delivers out of order too: a late `requested` / `processed` must not overwrite a
  // recorded failure, or a redelivered `failed` would then reopen the decided row.
  const failed = m.kind === "failed";
  const id = `refund:${m.refundId}`;
  const amount = formatMoney({
    amountMinor: m.amount.amountMinor,
    currency: m.amount.currency,
  } as never);
  await upsert(
    m.tenantId,
    id,
    m.kind === "requested" || failed,
    () => ({
      kind: "refund",
      sourceId: m.refundId,
      origin: "event",
      scopePath: null,
      title: `${failed ? "Card refund failed" : "Refund"} ${amount} · ${m.orderId ?? m.invoiceId ?? "payment"}`,
      summary: failed
        ? "The card couldn't take it back. Approve to credit the family's wallet instead, or decline to close it once settled another way."
        : `To ${m.destination === "wallet" ? "the family's wallet" : "the card"}`,
      requestedBy: null,
      requestedByName: "Commerce",
      requestedAt: new Date(m.occurredAt),
      amount: { amountMinor: m.amount.amountMinor, currency: m.amount.currency },
      athlete: null,
      href: "/refunds",
      priority: failed ? "high" : "normal",
      payload: { payerUserId: m.payerUserId, event: m.kind },
    }),
    (row) => {
      const event = row?.payload.event;
      return (
        (event === "resolved" && m.kind !== "resolved") ||
        (event === "failed" && !failed && m.kind !== "resolved") ||
        (failed && row?.status === "closed" && event === "failed")
      );
    },
  );
}

export const _refunds = new Subscription(refundChanged, "frontdesk-approvals-refunds", {
  handler: onRefundChanged,
});

export async function onTransferChanged(m: TransferChangedV1): Promise<void> {
  const soon = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  await upsert(m.tenantId, `transfer:${m.transferId}`, m.status === "requested", () => ({
    kind: "transfer",
    sourceId: m.transferId,
    origin: "event",
    scopePath: m.scopePath,
    title: `Transfer · ${m.athleteName}`,
    summary: `${m.fromTeamName} → ${m.toTeamName}${m.fromBranchName !== m.toBranchName ? ` (${m.toBranchName})` : ""} · from ${m.effectiveOn}`,
    requestedBy: null,
    requestedByName: m.requestedByName,
    requestedAt: new Date(m.requestedAt),
    amount: null,
    athlete: { id: m.athleteId, name: m.athleteName },
    href: `/people/athletes/${m.athleteId}`,
    priority: m.effectiveOn <= soon ? "high" : "normal",
    payload: {},
  }));
}

export const _transfers = new Subscription(transferChanged, "frontdesk-approvals-transfers", {
  handler: onTransferChanged,
});

export async function onDocumentChanged(m: DocumentChangedV1): Promise<void> {
  const type = DOCUMENT_TYPES[m.type as DocumentType]?.label ?? "Document";
  await upsert(m.tenantId, `document:${m.documentId}`, m.state === "pending", () => ({
    kind: "document",
    sourceId: m.documentId,
    origin: "event",
    scopePath: m.scopePath,
    title: `Verify ${type.toLowerCase()} · ${m.athleteName}`,
    summary: `${m.label ?? type}${m.expiresOn ? ` · expires ${m.expiresOn}` : ""} · added by ${m.uploadedByName}`,
    requestedBy: null,
    requestedByName: m.uploadedByName,
    requestedAt: new Date(m.uploadedAt),
    amount: null,
    athlete: { id: m.athleteId, name: m.athleteName },
    href: `/people/athletes/${m.athleteId}`,
    // A medical form gates eligibility — it goes to the top.
    priority: m.type === "medical_form" ? "high" : "normal",
    payload: {},
  }));
}

export const _documents = new Subscription(documentChanged, "frontdesk-approvals-documents", {
  handler: onDocumentChanged,
});

/** Open invoices per payer, for the walk-in lookup's balance. */
export async function onInvoiceChanged(m: InvoiceChangedV1): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: m.tenantId }, async (em) => {
    const open = !["paid", "voided"].includes(m.kind);
    const r = await em.findOne(InvoiceRefRow, { invoiceId: m.invoiceId });
    if (r) {
      r.open = open;
      r.amountDueMinor = m.amountDue.amountMinor;
      r.currency = m.amountDue.currency;
      r.dueOn = m.dueOn;
      r.updatedAt = new Date();
    } else
      em.create(InvoiceRefRow, {
        invoiceId: m.invoiceId,
        tenantId: m.tenantId as never,
        payerUserId: m.payerUserId,
        amountDueMinor: m.amountDue.amountMinor,
        currency: m.amountDue.currency,
        open,
        dueOn: m.dueOn,
        updatedAt: new Date(),
      });
    await em.flush();
  });
}

export const _invoices = new Subscription(invoiceChanged, "frontdesk-invoices", {
  handler: onInvoiceChanged,
});
