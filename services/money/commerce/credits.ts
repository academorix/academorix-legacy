import {
  allocateCredits,
  creditExpiry,
  DEFAULT_PACK_VALIDITY_DAYS,
  lotExpired,
  lotsToExpire,
  lotState,
  markUsesCredit,
  MAX_CREDITS_PER_GRANT,
  membershipCovers,
  packCredits,
  validityProblem,
  addDaysIso,
  type CreditLot,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { attendanceSubmitted, type AttendanceSubmittedV1 } from "../../academy/attendance/events";
import { guard } from "../../lib/errors";
import {
  InvoiceRow,
  MembershipRow,
  OrderRow,
  ProductRow,
  SessionCreditEntryRow,
  SessionCreditLotRow,
  type SessionCreditEntryE,
  type SessionCreditLotE,
} from "./entities";
import { invoiceChanged, type InvoiceChangedV1 } from "./events";
import { forEachTenant } from "./internal";
import { loadNames } from "./names";
import { systemActor, tenantRoot, userActor, writeOp, type Tx } from "./op";
import { holds, me, readScoped, staff, today } from "./shared";
import type { SessionCreditEntryWire, SessionCreditLotWire, SessionCreditsBoardWire } from "./wire";

/*
 * Session credits (REMAINING-TASKS 2.32): sessions a family prepaid or staff granted, debited one
 * per attended session and lapsing on a date. Units, not money — nothing here posts to the ledger
 * (a pack's price is the invoice; this is what that invoice bought).
 *
 *   session pack paid (`invoice-changed` paid)  → one lot per pack line: `sessions` × quantity
 *                                                  credits, valid `validity_days` (default 90)
 *   `attendance-submitted` (present / late)      → one credit debited from the lot that expires
 *                                                  first; a mark that later turns absent puts it
 *                                                  back. An athlete whose membership is active
 *                                                  keeps his credits (the membership covers it).
 *   daily cron                                   → what is left on a lapsed lot is written off
 *   staff (`finance.manage`)                     → grant credits (with a reason), void a lot
 *
 * Nothing stores a balance: remaining = SUM(entries) of a lot (append-only, unique key per
 * movement, so a redelivered event / replayed cron run never debits or expires twice).
 */

const SOON_DAYS = 14;
type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

// --- reading lots ------------------------------------------------------------------------------

interface LotWithEntries {
  lot: SessionCreditLotE;
  entries: SessionCreditEntryE[];
  remaining: number;
}

async function loadLots(
  em: EntityManager,
  where: { athleteId?: string } = {},
  scoped = true,
): Promise<LotWithEntries[]> {
  const lots = await em.find(
    SessionCreditLotRow,
    where.athleteId ? { athleteId: where.athleteId as never } : {},
    { orderBy: { grantedAt: "desc" }, ...(scoped ? {} : { filters: { scope: false } }) },
  );
  const entries = lots.length
    ? await em.find(
        SessionCreditEntryRow,
        { lotId: { $in: lots.map((l) => l.id) as never[] } },
        { orderBy: { createdAt: "desc" } },
      )
    : [];
  return lots.map((lot) => {
    const mine = entries.filter((e) => e.lotId === lot.id);
    return { lot, entries: mine, remaining: mine.reduce((n, e) => n + e.units, 0) };
  });
}

const dateOf = (d: string | Date) => String(d).slice(0, 10);

const domainLot = ({ lot, remaining }: LotWithEntries): CreditLot => ({
  id: lot.id,
  grantedAt: lot.grantedAt.toISOString(),
  expiresOn: lot.expiresOn ? dateOf(lot.expiresOn) : null,
  remaining,
});

function lotView(
  x: LotWithEntries,
  athleteName: string,
  day: string,
  manage: boolean,
): SessionCreditLotWire {
  const sum = (kind: string) =>
    x.entries.filter((e) => e.kind === kind).reduce((n, e) => n + e.units, 0);
  const d = domainLot(x);
  const state =
    x.remaining > 0
      ? lotState(d, day)
      : sum("void") < 0 && sum("expiry") === 0
        ? "void"
        : sum("expiry") < 0
          ? "expired"
          : "used";
  return {
    id: x.lot.id,
    athlete: { id: x.lot.athleteId, name: athleteName },
    source: x.lot.source,
    reason: x.lot.reason,
    invoiceId: (x.lot.invoiceId as string | null) ?? null,
    unitsGranted: x.lot.unitsGranted,
    remaining: x.remaining,
    used: -(sum("debit") + sum("reversal")),
    grantedAt: x.lot.grantedAt.toISOString(),
    expiresOn: d.expiresOn,
    state,
    recent: x.entries.slice(0, 8).map((e): SessionCreditEntryWire => ({
      id: e.id,
      kind: e.kind,
      units: e.units,
      at: e.createdAt.toISOString(),
      sessionId: (e.sessionRef as string | null) ?? null,
      reason: e.reason,
    })),
    can: { void: manage && x.remaining > 0 },
  };
}

async function board(
  a: Parameters<typeof readScoped>[0],
  athleteId: string | undefined,
): Promise<SessionCreditsBoardWire> {
  const lots = await readScoped(a, (em) => loadLots(em, { athleteId }));
  const names = await loadNames(
    lots.map((x) => x.lot.athleteId),
    [],
  );
  const day = today();
  const soon = addDaysIso(day, SOON_DAYS);
  const usable = lots.filter((x) => x.remaining > 0 && !lotExpired(domainLot(x), day));
  return {
    lots: lots.map((x) =>
      lotView(x, names.athleteName(x.lot.athleteId), day, holds(a, "finance.manage")),
    ),
    summary: {
      athletes: new Set(usable.map((x) => x.lot.athleteId)).size,
      usable: usable.reduce((n, x) => n + x.remaining, 0),
      expiringSoon: usable
        .filter((x) => x.lot.expiresOn && dateOf(x.lot.expiresOn) <= soon)
        .reduce((n, x) => n + x.remaining, 0),
    },
    can: { grant: holds(a, "finance.manage") },
  };
}

/** `GET /commerce/admin/session-credits` — Finance › Session credits (orders / finance staff). */
export const sessionCredits = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/session-credits" },
  async (req: { athleteId?: Query<"athleteId"> }): Promise<SessionCreditsBoardWire> =>
    guard(async () => {
      const a = me();
      if (!holds(a, "finance.manage")) staff(a, "orders.manage");
      if (req.athleteId) fromPublicId("athlete", req.athleteId);
      return board(a, req.athleteId);
    }),
);

// --- staff writes ------------------------------------------------------------------------------

interface GrantSessionCreditsRequest extends Idem {
  athleteId: string;
  /** Whole credits, 1–500. */
  units: number;
  /** Days the credits stay usable from today; null = they never lapse. */
  validityDays: number | null;
  reason: string;
}

/** `POST /commerce/admin/session-credits` — grant credits to an athlete (finance.manage). */
export const grantSessionCredits = api(
  { expose: true, auth: true, method: "POST", path: "/commerce/admin/session-credits" },
  async (req: GrantSessionCreditsRequest): Promise<SessionCreditLotWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      fromPublicId("athlete", req.athleteId);
      if (!Number.isInteger(req.units) || req.units < 1 || req.units > MAX_CREDITS_PER_GRANT)
        throw APIError.invalidArgument(`Grant 1–${MAX_CREDITS_PER_GRANT} credits`);
      const bad = validityProblem(req.validityDays ?? null);
      if (bad) throw APIError.invalidArgument(bad);
      const reason = req.reason?.trim() ?? "";
      if (!reason) throw APIError.invalidArgument("Give a reason");
      if (reason.length > 300) throw APIError.invalidArgument("The reason is too long");
      // The credits sit where the athlete is billed: his live membership, else his own scope.
      const membership = await readScoped(a, (em) =>
        em.findOne(
          MembershipRow,
          { athleteId: req.athleteId as never, status: { $ne: "cancelled" } },
          { orderBy: { createdAt: "desc" } },
        ),
      );
      const athlete = membership
        ? null
        : (await loadNames([req.athleteId], [])).athlete(req.athleteId);
      const where = membership
        ? { scopeId: membership.scopeId as string, scopePath: membership.scopePath }
        : athlete
          ? { scopeId: athlete.scopeId, scopePath: athlete.scopePath }
          : null;
      if (!where) throw APIError.notFound("athlete not found");
      staff(a, "finance.manage", where.scopePath);
      const lotId = await writeOp(
        userActor(a),
        { op: "grantSessionCredits", key: req.idempotencyKey, request: req },
        async (tx) => {
          const lot = createLot(tx, {
            athleteId: req.athleteId,
            scopeId: where.scopeId,
            scopePath: where.scopePath,
            source: "manual",
            sourceKey: `manual:${req.idempotencyKey}`,
            units: req.units,
            expiresOn: creditExpiry(tx.today, req.validityDays ?? null),
            reason,
            grantedBy: tx.actor.auth?.userID ?? null,
            invoiceId: null,
            productId: null,
          });
          await tx.audit({
            action: "session_credits.granted",
            scopePath: where.scopePath,
            target: {
              type: "session_credits",
              id: lot.id,
              label: `${req.units} credits`,
              athleteId: req.athleteId,
            },
            changes: [
              { field: "units", after: req.units, class: "public" },
              { field: "expiresOn", after: lot.expiresOn ?? null, class: "public" },
            ],
            reason,
          });
          return lot.id;
        },
      );
      const out = (await board(a, req.athleteId)).lots.find((l) => l.id === lotId);
      if (!out) throw APIError.notFound("credits not found");
      return out;
    }),
);

interface VoidSessionCreditsRequest extends Idem {
  lotId: string;
  reason: string;
}

/** `PUT /commerce/admin/session-credits/:lotId/void` — write off what is left (finance.manage). */
export const voidSessionCredits = api(
  { expose: true, auth: true, method: "PUT", path: "/commerce/admin/session-credits/:lotId/void" },
  async (req: VoidSessionCreditsRequest): Promise<SessionCreditLotWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      fromPublicId("sessionCreditLot", req.lotId);
      const reason = req.reason?.trim() ?? "";
      if (!reason) throw APIError.invalidArgument("Give a reason");
      if (reason.length > 300) throw APIError.invalidArgument("The reason is too long");
      const found = (await readScoped(a, (em) => loadLots(em))).find((x) => x.lot.id === req.lotId);
      if (!found) throw APIError.notFound("credits not found");
      staff(a, "finance.manage", found.lot.scopePath);
      await writeOp(
        userActor(a),
        { op: "voidSessionCredits", key: req.idempotencyKey, request: req },
        async (tx) => {
          await lockLots(tx.em, found.lot.athleteId);
          const now = (await loadLots(tx.em, { athleteId: found.lot.athleteId }, false)).find(
            (x) => x.lot.id === req.lotId,
          );
          if (!now || now.remaining < 1)
            throw APIError.failedPrecondition("There are no credits left to void");
          addEntry(tx, now.lot, "void", -now.remaining, `void:${now.lot.id}`, null, reason);
          await tx.audit({
            action: "session_credits.voided",
            scopePath: now.lot.scopePath,
            target: {
              type: "session_credits",
              id: now.lot.id,
              label: `${now.remaining} credits`,
              athleteId: now.lot.athleteId,
            },
            changes: [{ field: "voidedUnits", after: now.remaining, class: "public" }],
            reason,
          });
          return null;
        },
      );
      const out = (await board(a, found.lot.athleteId)).lots.find((l) => l.id === req.lotId);
      if (!out) throw APIError.notFound("credits not found");
      return out;
    }),
);

// --- the writers --------------------------------------------------------------------------------

function addEntry(
  tx: Pick<Tx, "em" | "tenantID" | "now" | "actor">,
  lot: Pick<SessionCreditLotE, "id" | "athleteId">,
  kind: "grant" | "debit" | "reversal" | "expiry" | "void",
  units: number,
  key: string,
  sessionRef: string | null,
  reason = "",
) {
  return tx.em.create(SessionCreditEntryRow, {
    id: newPublicId("sessionCreditEntry"),
    tenantId: tx.tenantID as never,
    lotId: lot.id,
    athleteId: lot.athleteId,
    kind,
    units,
    key,
    sessionRef: (sessionRef ?? null) as never,
    reason,
    actorUserId: (tx.actor.auth?.userID ?? null) as never,
    createdAt: tx.now,
  });
}

interface NewLot {
  athleteId: string;
  scopeId: string;
  scopePath: string;
  source: "pack" | "manual";
  sourceKey: string;
  units: number;
  expiresOn: string | null;
  reason: string;
  grantedBy: string | null;
  invoiceId: string | null;
  productId: string | null;
}

function createLot(
  tx: Pick<Tx, "em" | "tenantID" | "now" | "actor">,
  n: NewLot,
): SessionCreditLotE {
  const lot = tx.em.create(SessionCreditLotRow, {
    id: newPublicId("sessionCreditLot"),
    tenantId: tx.tenantID as never,
    scopeId: n.scopeId as never,
    scopePath: n.scopePath,
    athleteId: n.athleteId as never,
    source: n.source,
    sourceKey: n.sourceKey,
    invoiceId: n.invoiceId as never,
    productId: n.productId as never,
    unitsGranted: n.units,
    grantedAt: tx.now,
    expiresOn: n.expiresOn,
    reason: n.reason,
    grantedBy: n.grantedBy as never,
  });
  addEntry(tx, lot, "grant", n.units, `grant:${lot.id}`, null, n.reason);
  return lot;
}

/** Row-lock an athlete's lots so two debits can't both take the last credit. */
async function lockLots(em: EntityManager, athleteId: string) {
  await em.execute(
    `SELECT id FROM session_credit_lots
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND athlete_id = ?
      ORDER BY id FOR UPDATE`,
    [fromPublicId("athlete", athleteId)],
  );
}

// --- a session pack was paid -------------------------------------------------------------------

/** `invoice-changed` paid → credits for each session-pack line of the invoice's order. */
export async function onPackInvoicePaid(msg: InvoiceChangedV1): Promise<void> {
  if (msg.kind !== "paid") return;
  await writeOp(
    systemActor(msg.tenantId, "Session credits"),
    { op: "packCredits", key: `pack:${msg.invoiceId}`, request: { invoice: msg.invoiceId } },
    async (tx) => {
      const inv = await tx.em.findOne(InvoiceRow, { id: msg.invoiceId as never });
      const order = inv?.orderId
        ? await tx.em.findOne(OrderRow, { id: inv.orderId as never })
        : null;
      if (!inv || !order) return { granted: 0 };
      let granted = 0;
      for (const l of order.lines) {
        if (l.kind !== "session_pack" || !l.productId) continue;
        if (!l.athleteId) {
          // A pack bought for no athlete can't be credited to one; staff grant it by hand.
          warn("a session pack line has no athlete; no credits granted", { order: order.id });
          continue;
        }
        const product = await tx.em.findOne(ProductRow, { id: l.productId as never });
        const units = packCredits(product?.sessions ?? null, l.quantity);
        if (units === 0) continue;
        const sourceKey = `pack:${inv.id}:${l.id}`;
        if (await tx.em.findOne(SessionCreditLotRow, { sourceKey })) continue;
        const lot = createLot(tx, {
          athleteId: l.athleteId,
          scopeId: inv.scopeId,
          scopePath: inv.scopePath,
          source: "pack",
          sourceKey,
          units,
          expiresOn: creditExpiry(tx.today, product?.validityDays ?? DEFAULT_PACK_VALIDITY_DAYS),
          reason: l.description,
          grantedBy: null,
          invoiceId: inv.id,
          productId: l.productId,
        });
        await tx.audit({
          action: "session_credits.granted",
          scopePath: inv.scopePath,
          target: {
            type: "session_credits",
            id: lot.id,
            label: `${units} credits · ${l.description}`,
            athleteId: l.athleteId,
          },
          changes: [
            { field: "units", after: units, class: "public" },
            { field: "expiresOn", after: lot.expiresOn ?? null, class: "public" },
          ],
          reason: "Session pack paid",
          dedupeKey: `session_credits.granted:${sourceKey}`,
        });
        granted += units;
      }
      return { granted };
    },
  );
}

export const _sessionPackPaid = new Subscription(invoiceChanged, "commerce-session-pack-credits", {
  handler: onPackInvoicePaid,
});

// --- attendance debits ---------------------------------------------------------------------------

type Mark = NonNullable<AttendanceSubmittedV1["marks"]>[number];

/**
 * Bring one athlete's credits for one session in line with his mark: present / late → one credit
 * debited (unless a membership covers him, or he has none); absent / excused → a debit already
 * taken is put back. Idempotent: re-running the same register changes nothing.
 */
async function syncMark(tx: Tx, msg: AttendanceSubmittedV1, mark: Mark): Promise<string> {
  const em = tx.em;
  const athlete = mark.athleteId;
  await lockLots(em, athlete);
  const lots = await loadLots(em, { athleteId: athlete }, false);
  if (lots.length === 0) return "no credits";
  const session = msg.eventId;
  const mine = lots.flatMap((x) =>
    x.entries.filter((e) => e.sessionRef === session).map((e) => ({ e, lot: x.lot })),
  );
  const net = (lotId: string) =>
    mine
      .filter((m) => m.lot.id === lotId && (m.e.kind === "debit" || m.e.kind === "reversal"))
      .reduce((n, m) => n + m.e.units, 0);
  const count = (lotId: string, kind: string) =>
    mine.filter((m) => m.lot.id === lotId && m.e.kind === kind).length;
  const debited = lots.reduce((n, x) => n - net(x.lot.id), 0);
  const day = msg.occurredAt.slice(0, 10);

  if (markUsesCredit(mark.status)) {
    if (debited > 0) return "already debited";
    const memberships = await em.find(MembershipRow, { athleteId: athlete as never });
    if (membershipCovers(memberships)) return "covered by membership";
    const alloc = allocateCredits(lots.map(domainLot), 1, day);
    if (!alloc) return "no usable credits";
    for (const al of alloc) {
      const lot = lots.find((x) => x.lot.id === al.lotId)!.lot;
      addEntry(
        tx,
        lot,
        "debit",
        -al.units,
        `debit:${session}:${athlete}:${lot.id}:${count(lot.id, "debit")}`,
        session,
        "Attended",
      );
    }
    return "debited";
  }
  if (debited === 0) return "nothing to put back";
  for (const x of lots) {
    const back = -net(x.lot.id);
    if (back > 0)
      addEntry(
        tx,
        x.lot,
        "reversal",
        back,
        `reversal:${session}:${athlete}:${x.lot.id}:${count(x.lot.id, "reversal")}`,
        session,
        "Attendance changed",
      );
  }
  return "put back";
}

/** `attendance-submitted` → each athlete's credit for the session. */
export async function onAttendanceSubmitted(msg: AttendanceSubmittedV1): Promise<void> {
  for (const mark of msg.marks ?? [])
    await writeOp(
      systemActor(msg.tenantId, "Session credits"),
      {
        op: "attendanceCredit",
        key: `${msg.dedupeKey}:${mark.athleteId}`.slice(0, 160),
        request: { session: msg.eventId, athlete: mark.athleteId, status: mark.status },
      },
      async (tx) => ({ result: await syncMark(tx, msg, mark) }),
    );
}

export const _sessionCreditAttendance = new Subscription(
  attendanceSubmitted,
  "commerce-session-credits-attendance",
  { handler: onAttendanceSubmitted },
);

// --- expiry ---------------------------------------------------------------------------------------

/** Write off what is left on lots whose last day is behind `tx.today`. Returns the units written off. */
export async function expireSessionCredits(tx: Tx): Promise<number> {
  const lapsed = await tx.em.find(SessionCreditLotRow, { expiresOn: { $lt: tx.today } });
  if (!lapsed.length) return 0;
  const entries = await tx.em.find(SessionCreditEntryRow, {
    lotId: { $in: lapsed.map((l) => l.id) as never[] },
  });
  const todo = lotsToExpire(
    lapsed.map((lot) =>
      domainLot({
        lot,
        entries: [],
        remaining: entries.filter((e) => e.lotId === lot.id).reduce((n, e) => n + e.units, 0),
      }),
    ),
    tx.today,
  );
  let units = 0;
  const root = await tenantRoot(tx);
  for (const t of todo) {
    const lot = lapsed.find((l) => l.id === t.lotId)!;
    addEntry(tx, lot, "expiry", -t.units, `expire:${lot.id}`, null, "Expired");
    units += t.units;
    await tx.audit({
      action: "session_credits.expired",
      scopePath: lot.scopePath || root,
      target: {
        type: "session_credits",
        id: lot.id,
        label: `${t.units} credits`,
        athleteId: lot.athleteId,
      },
      changes: [{ field: "expiredUnits", after: t.units, class: "public" }],
      dedupeKey: `session_credits.expired:${lot.id}`,
    });
  }
  return units;
}

/** Internal: expire lapsed session credits for every tenant (the daily cron's body). */
export const runSessionCreditExpiry = api(
  { expose: false, method: "POST", path: "/internal/commerce/session-credit-expiry/run" },
  async (req: { day?: string }): Promise<{ expired: number }> => {
    const day = req.day ?? today();
    const expired = await forEachTenant("session credit expiry", (t) =>
      writeOp(
        systemActor(t, "Session credit expiry"),
        { op: "sessionCreditExpiry", key: `session-credit-expiry:${day}:${t}`, request: { day } },
        (tx) => expireSessionCredits({ ...tx, today: day }),
      ),
    );
    return { expired };
  },
);

/** Cron target (no parameters): today's expiry. */
export const sessionCreditExpiryDaily = api(
  { expose: false, method: "POST", path: "/internal/commerce/session-credit-expiry/daily" },
  async (): Promise<{ expired: number }> => runSessionCreditExpiry({}),
);

export const _sessionCreditExpiry = new CronJob("commerce-session-credit-expiry", {
  title: "Write off session credits past their last day",
  schedule: "30 0 * * *",
  endpoint: sessionCreditExpiryDaily,
});
