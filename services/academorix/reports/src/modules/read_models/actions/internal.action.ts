import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import type {
  AttendanceHistoryImportedV1,
  AttendanceHistoryUndoneV1,
  AttendanceSubmittedV1,
} from "../../../../../attendance/src/infra/topics";
import type {
  InvoiceChangedV1,
  PaymentAttemptRecordedV1,
  RefundChangedV1,
} from "../../../../../../pay/commerce/src/infra/topics";
import type {
  AthleteRegisteredV1,
  EnrollmentChangedV1,
} from "../../../../../people/src/infra/topics";
import type {
  SessionChangedV1,
  SessionHistoryImportedV1,
  SessionHistoryUndoneV1,
} from "../../../../../scheduling/src/infra/topics";
import { guard } from "#lib/errors";
import {
  RptAthleteRow,
  RptCollectionRow,
  RptEnrollmentRow,
  RptInvoiceRow,
  RptLeadRow,
  RptMarkRow,
  RptPaymentAttemptRow,
  RptPersonRow,
  RptRefundRow,
  RptSessionRow,
  RptSettingsRow,
  RptTeamRow,
  type CoachRef,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Read-model upkeep. The subscriptions (subscriptions.ts) hand the owners' event payloads to
 * the `apply*` functions below; the internal endpoints (expose: false, no auth — the calling
 * service names the tenant) accept the same payloads for backfill and for what the events
 * don't carry yet (team capacity + coaches, full register marks with RSVPs, CRM leads, staff
 * names / e-mails, the reporting currency). Every apply is an upsert keyed on the owner's ids,
 * so at-least-once redelivery is safe.
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

async function upsert<T extends object>(
  em: Em,
  // oxlint-disable-next-line typescript/no-explicit-any -- any defineEntity schema
  entity: any,
  where: Record<string, unknown>,
  data: Record<string, unknown>,
): Promise<T> {
  const row = (await em.findOne(entity as never, where as never)) as T | null;
  if (row) {
    Object.assign(row, data);
    return row;
  }
  return em.create(entity as never, { ...where, ...data } as never) as T;
}

/**
 * Upsert one athlete row, unless the athlete's own account was erased (`erased_at`, ACA-2104):
 * then the masked name and the cleared photo stay, whatever a late or redelivered event carries.
 *
 * ACA-3954 (CTO ruling 3 Dec, child data): reports draws no child photo anywhere, so every write
 * here (the sync endpoint and the athlete-registered event alike) stores `photo_url` NULL and so
 * clears a copy stored before the ruling.
 */
async function upsertAthlete(em: Em, tenantId: string, id: string, data: { name: string }) {
  const row = await em.findOne(RptAthleteRow, { id: id as never });
  if (row?.erasedAt) return;
  await upsert(
    em,
    RptAthleteRow,
    { id },
    { tenantId, name: data.name, photoUrl: null, updatedAt: new Date() },
  );
}

// --- apply: events --------------------------------------------------------------------------------

export async function applyAthleteRegistered(em: Em, m: AthleteRegisteredV1) {
  await upsertAthlete(em, m.tenantId, m.athleteId, {
    name: `${m.athlete.firstName} ${m.athlete.lastName}`,
  });
  if (m.enrollment)
    await upsert(
      em,
      RptEnrollmentRow,
      { id: m.enrollment.enrollmentId },
      {
        tenantId: m.tenantId,
        athleteId: m.athleteId,
        teamId: m.enrollment.teamId,
        startedOn: m.enrollment.startedOn,
        endedOn: null,
        endReason: null,
        updatedAt: new Date(),
      },
    );
  await em.flush();
}

export async function applyEnrollmentChanged(em: Em, m: EnrollmentChangedV1) {
  const row = await em.findOne(RptEnrollmentRow, { id: m.enrollmentId as never });
  if (m.kind === "ended") {
    if (row) {
      row.endedOn = m.on;
      row.endReason = m.transferId ? "transfer" : (m.endReason ?? null);
      row.updatedAt = new Date();
    } else
      em.create(RptEnrollmentRow, {
        id: m.enrollmentId as never,
        tenantId: m.tenantId as never,
        athleteId: m.athleteId as never,
        teamId: m.teamId as never,
        startedOn: m.on,
        endedOn: m.on,
        endReason: m.transferId ? "transfer" : (m.endReason ?? null),
        updatedAt: new Date(),
      });
  } else
    await upsert(
      em,
      RptEnrollmentRow,
      { id: m.enrollmentId },
      {
        tenantId: m.tenantId,
        athleteId: m.athleteId,
        teamId: m.teamId,
        startedOn: m.on,
        endedOn: null,
        endReason: null,
        updatedAt: new Date(),
      },
    );
  await em.flush();
}

export async function applySessionChanged(em: Em, m: SessionChangedV1) {
  if (m.kind === "rsvp_reminder") return;
  const row = await em.findOne(RptSessionRow, { eventId: m.eventId as never });
  await upsert(
    em,
    RptSessionRow,
    { eventId: m.eventId },
    {
      tenantId: m.tenantId,
      teamId: m.teamId,
      title: m.title,
      startsAt: new Date(m.startsAt),
      endsAt: new Date(m.endsAt),
      status:
        m.kind === "cancelled"
          ? "cancelled"
          : m.status === "completed" || row?.status === "completed"
            ? "completed"
            : "scheduled",
      venue: m.venue ?? row?.venue ?? "",
      homeAway: m.homeAway !== undefined ? m.homeAway : (row?.homeAway ?? null),
      updatedAt: new Date(),
    },
  );
  await em.flush();
}

/** History import (J2): imported past sessions. They are over, so a non-cancelled one is completed. */
export async function applySessionHistoryImported(em: Em, m: SessionHistoryImportedV1) {
  for (const s of m.sessions)
    await upsert(
      em,
      RptSessionRow,
      { eventId: s.eventId },
      {
        tenantId: m.tenantId,
        teamId: s.teamId,
        title: s.title,
        startsAt: new Date(s.startsAt),
        endsAt: new Date(s.endsAt),
        status: s.status === "cancelled" ? "cancelled" : "completed",
        venue: s.venue,
        homeAway: null,
        updatedAt: new Date(),
      },
    );
  await em.flush();
}

/** Undo of a history import (MS-1e): the removed sessions stop counting. Idempotent: a redelivery deletes nothing more. */
export async function applySessionHistoryUndone(em: Em, m: SessionHistoryUndoneV1) {
  if (!m.eventIds.length) return;
  await em.nativeDelete(RptSessionRow, { eventId: { $in: [...m.eventIds] } });
}

/** Undo of an attendance history import (MS-1e): the removed marks stop counting. Idempotent. */
export async function applyAttendanceHistoryUndone(em: Em, m: AttendanceHistoryUndoneV1) {
  for (const x of m.marks)
    await em.nativeDelete(RptMarkRow, { eventId: x.eventId, athleteId: x.athleteId });
}

/** History import (J2): the imported marks, on confirmed registers. */
export async function applyAttendanceHistoryImported(em: Em, m: AttendanceHistoryImportedV1) {
  for (const r of m.registers)
    await applyRegister(
      em,
      m.tenantId,
      r.eventId,
      true,
      r.marks.map((x) => ({ athleteId: x.athleteId, status: x.status, rsvp: null })),
      new Date(m.occurredAt),
    );
}

/**
 * A register. The v1 event carries counts + unexcused absentees only: everyone else on the
 * team's roster is recorded present. The detailed path (`syncRegister`, per-athlete status +
 * RSVP) overwrites this when the owner sends it.
 */
export async function applyAttendanceSubmitted(em: Em, m: AttendanceSubmittedV1) {
  // The detailed register (late / excused / RSVP) travels on the event now.
  if (m.marks?.length) {
    await applyRegister(
      em,
      m.tenantId,
      m.eventId,
      m.state === "confirmed",
      m.marks.map((x) => ({ athleteId: x.athleteId, status: x.status, rsvp: x.rsvp })),
      new Date(m.occurredAt),
    );
    return;
  }
  const roster = await em.find(RptEnrollmentRow, { teamId: m.teamId as never, endedOn: null });
  const absent = new Set(m.absentAthleteIds);
  const ids = new Set([...roster.map((e) => e.athleteId as string), ...absent]);
  const marks = [...ids].map((athleteId) => ({
    athleteId,
    status: absent.has(athleteId) ? "absent" : "present",
    rsvp: null,
  }));
  await applyRegister(
    em,
    m.tenantId,
    m.eventId,
    m.state === "confirmed",
    marks,
    new Date(m.occurredAt),
    true,
  );
}

export async function applyRegister(
  em: Em,
  tenantId: string,
  eventId: string,
  confirmed: boolean,
  marks: { athleteId: string; status: string; rsvp: string | null }[],
  at: Date,
  keepDetail = false,
) {
  for (const x of marks) {
    const row = await em.findOne(RptMarkRow, {
      eventId: eventId as never,
      athleteId: x.athleteId as never,
    });
    if (row) {
      // A coarse (event-derived) mark never overwrites a detailed late / excused one.
      if (
        !(
          keepDetail &&
          (row.status === "late" || row.status === "excused") &&
          x.status === "present"
        )
      )
        row.status = x.status;
      if (x.rsvp !== null || !keepDetail) row.rsvp = x.rsvp;
      row.confirmed = confirmed;
      row.at = at;
    } else
      em.create(RptMarkRow, {
        eventId: eventId as never,
        athleteId: x.athleteId as never,
        tenantId: tenantId as never,
        status: x.status,
        rsvp: x.rsvp,
        confirmed,
        at,
      });
  }
  await em.flush();
}

export async function applyInvoiceChanged(em: Em, m: InvoiceChangedV1) {
  const row = await em.findOne(RptInvoiceRow, { invoiceId: m.invoiceId as never });
  const previousDue = row?.amountDueMinor ?? m.total.amountMinor;
  // Events arrive at least once and unordered: a late one (an earlier part payment after the final
  // one) never reopens what a later one settled. A due only falls, unless the total itself changed.
  const stale =
    !!row &&
    m.kind !== "voided" &&
    row.totalMinor === m.total.amountMinor &&
    m.amountDue.amountMinor > previousDue;
  const due = stale ? previousDue : m.amountDue.amountMinor;
  const fx = m.reporting ?? null;
  // A row stored before conversion existed has no reporting due: its collections stay unconverted.
  const previousReportingDue = row
    ? (row.reportingAmountDueMinor ?? null)
    : (fx?.totalMinor ?? null);
  const reportingDue = stale ? previousReportingDue : (fx?.amountDueMinor ?? null);
  const status =
    m.kind === "voided"
      ? "void"
      : due === 0
        ? "paid"
        : m.kind === "overdue"
          ? "overdue"
          : due < m.total.amountMinor
            ? "partially_paid"
            : row?.status === "overdue"
              ? "overdue"
              : "issued";
  await upsert(
    em,
    RptInvoiceRow,
    { invoiceId: m.invoiceId },
    {
      tenantId: m.tenantId,
      number: m.number,
      payerUserId: m.payerUserId,
      athleteId: m.athleteId,
      currency: m.total.currency,
      totalMinor: m.total.amountMinor,
      amountDueMinor: due,
      issuedAt: row?.issuedAt ?? new Date(m.occurredAt),
      dueOn: m.dueOn,
      status,
      updatedAt: new Date(),
      reportingCurrency: fx?.currency ?? null,
      reportingTotalMinor: fx?.totalMinor ?? null,
      reportingAmountDueMinor: reportingDue,
    },
  );
  // What came in: the payment's own amount when the event carries it (a part or final payment,
  // dated by that payment), else the drop in the amount due (a credit, an older event); in the
  // reporting currency the payment's own frozen amount, else the drop between the frozen dues.
  const paid = m.kind !== "voided" ? (m.paid?.amountMinor ?? 0) : 0;
  const amount = paid > 0 ? paid : m.kind !== "voided" ? previousDue - due : 0;
  const reportingDrop =
    fx && !stale && previousReportingDue !== null ? previousReportingDue - fx.amountDueMinor : null;
  const reportingAmount = paid > 0 ? (fx?.paidMinor ?? reportingDrop) : reportingDrop;
  if (
    amount > 0 &&
    !(await em.findOne(RptCollectionRow, { dedupeKey: `${m.tenantId}:${m.dedupeKey}` }))
  )
    em.create(RptCollectionRow, {
      // Tenant-qualified: the key space is global, rows are not.
      dedupeKey: `${m.tenantId}:${m.dedupeKey}`,
      tenantId: m.tenantId as never,
      invoiceId: m.invoiceId as never,
      amountMinor: amount,
      currency: m.amountDue.currency,
      at: new Date(m.occurredAt),
      reportingCurrency: fx && reportingAmount !== null ? fx.currency : null,
      reportingAmountMinor: fx && reportingAmount !== null ? reportingAmount : null,
    });
  await em.flush();
}

/** Upsert one payment attempt (keyed on its id — redelivery-safe; an attempt never changes). */
export async function applyPaymentAttempt(em: Em, m: PaymentAttemptRecordedV1) {
  await upsert(
    em,
    RptPaymentAttemptRow,
    { attemptId: m.attemptId },
    {
      tenantId: m.tenantId,
      invoiceId: m.invoiceId,
      outcome: m.outcome,
      declineCode: m.declineCode,
      amountMinor: m.amount.amountMinor,
      currency: m.amount.currency,
      attemptedAt: new Date(m.occurredAt),
    },
  );
  await em.flush();
}

/** Upsert the refund's latest state (keyed on the refund id — redelivery-safe). */
export async function applyRefundChanged(em: Em, m: RefundChangedV1) {
  if (m.kind === "resolved") return; // the refund stays failed; a wallet reissue is its own refund
  const row = await em.findOne(RptRefundRow, { refundId: m.refundId as never });
  // At-least-once, unordered: a late `requested` never undoes a processed / failed refund.
  if (m.kind === "requested" && row && row.status !== "requested") return;
  await upsert(
    em,
    RptRefundRow,
    { refundId: m.refundId },
    {
      tenantId: m.tenantId,
      invoiceId: m.invoiceId,
      amountMinor: m.amount.amountMinor,
      currency: m.amount.currency,
      status: m.kind,
      processedAt: m.kind === "processed" ? new Date(m.occurredAt) : (row?.processedAt ?? null),
      updatedAt: new Date(),
      // A `processed` event carries the frozen amount; a later `failed` keeps it (the row drops
      // out of the finance totals by its status, never by editing the frozen amount).
      reportingCurrency: m.reporting?.currency ?? null,
      reportingAmountMinor: m.reporting?.amountMinor ?? null,
    },
  );
  await em.flush();
}

/**
 * commerce's FX backfill (row 2.48): conversions it froze later for movements that had none (rows
 * from before conversion existed, or a currency with no rate then). Only rows still unconverted
 * take them, so a redelivery or an already-converted row changes nothing.
 */
export interface FxBackfillSync {
  tenantId: string;
  invoices: {
    invoiceId: string;
    reporting: { currency: string; totalMinor: number; amountDueMinor: number };
  }[];
  refunds: { refundId: string; reporting: { currency: string; amountMinor: number } }[];
}

export async function applyFxBackfill(em: Em, m: FxBackfillSync): Promise<number> {
  let n = 0;
  for (const { invoiceId, reporting: fx } of m.invoices) {
    const row = await em.findOne(RptInvoiceRow, { invoiceId: invoiceId as never });
    if (!row || row.reportingCurrency !== null) continue;
    row.reportingCurrency = fx.currency;
    row.reportingTotalMinor = fx.totalMinor;
    row.reportingAmountDueMinor = fx.amountDueMinor;
    // The invoice's collections share what its payments froze (total less the frozen due).
    // shortcut: split pro rata over the collection rows (exact for the usual single "paid" row);
    // carry the payment key on rpt_collections if per-payment amounts are ever needed.
    const open = (
      await em.find(
        RptCollectionRow,
        { invoiceId: invoiceId as never, reportingCurrency: null },
        { orderBy: { at: "asc" } },
      )
    ).filter((c) => c.currency === row.currency);
    const collected = fx.totalMinor - fx.amountDueMinor;
    const original = open.reduce((s, c) => s + c.amountMinor, 0);
    let given = 0;
    open.forEach((c, i) => {
      const share =
        i === open.length - 1
          ? collected - given
          : Math.round((collected * c.amountMinor) / original);
      given += share;
      c.reportingCurrency = fx.currency;
      c.reportingAmountMinor = share;
    });
    n++;
  }
  for (const { refundId, reporting: fx } of m.refunds) {
    const row = await em.findOne(RptRefundRow, { refundId: refundId as never });
    if (!row || row.reportingCurrency !== null) continue;
    row.reportingCurrency = fx.currency;
    row.reportingAmountMinor = fx.amountMinor;
    n++;
  }
  await em.flush();
  return n;
}

// --- internal sync endpoints ------------------------------------------------------------------------

/** commerce pushes the conversions its FX backfill froze (row 2.48). */
export const syncFxBackfill = api(
  { expose: false, method: "POST", path: "/internal/reports/fx-backfill" },
  async (req: FxBackfillSync): Promise<{ updated: number }> =>
    guard(async () => ({
      updated: await inTenant(req.tenantId, (em) => applyFxBackfill(em, req)),
    })),
);

export interface RptTeamSync {
  id: string;
  scopePath: string;
  name: string;
  sportKey: string;
  branchScopeId: string;
  branchName: string;
  capacity: number;
  coaches: CoachRef[];
  status: string;
}

export async function applyTeam(em: Em, tenantId: string, t: RptTeamSync) {
  await upsert(
    em,
    RptTeamRow,
    { id: t.id },
    {
      tenantId,
      scopeId: toPublicId("scope", fromPublicId("team", t.id)),
      scopePath: t.scopePath,
      name: t.name,
      sportKey: t.sportKey,
      branchScopeId: t.branchScopeId,
      branchName: t.branchName,
      capacity: t.capacity,
      coaches: t.coaches,
      status: t.status,
      updatedAt: new Date(),
    },
  );
  await em.flush();
}

export async function applyPerson(
  em: Em,
  tenantId: string,
  p: { userId: string; name: string; email: string },
) {
  fromPublicId("user", p.userId);
  // An erased member (ACA-2104) keeps the masked name and no e-mail, whatever a late event says.
  const row = await em.findOne(RptPersonRow, { userId: p.userId as never });
  if (row?.erasedAt) return;
  await upsert(
    em,
    RptPersonRow,
    { userId: p.userId },
    { tenantId, name: p.name, email: p.email, updatedAt: new Date() },
  );
  await em.flush();
}

export async function applyLead(em: Em, tenantId: string, l: RptLeadSync) {
  await upsert(
    em,
    RptLeadRow,
    { leadId: l.leadId },
    {
      tenantId,
      stage: l.stage,
      source: l.source,
      sportKey: l.sportKey,
      branchScopeId: l.branchScopeId,
      trialBooked: l.trialBooked,
      registered: l.registered,
      lostReason: l.lostReason,
      createdAt: new Date(l.createdAt),
    },
  );
  await em.flush();
}

/** Interim / dev-seed feed; production teams arrive from `tenancy.team-changed`. */
export const syncTeam = api(
  { expose: false, method: "POST", path: "/internal/reports/teams" },
  async (req: { tenantId: string; team: RptTeamSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyTeam(em, req.tenantId, req.team));
      return { ok: true };
    }),
);

export const syncAthlete = api(
  { expose: false, method: "POST", path: "/internal/reports/athletes" },
  async (req: {
    tenantId: string;
    id: string;
    name: string;
    photoUrl: string | null;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      fromPublicId("athlete", req.id);
      await inTenant(req.tenantId, async (em) => {
        // ACA-3954: `req.photoUrl` is never stored; upsertAthlete clears any stored copy.
        await upsertAthlete(em, req.tenantId, req.id, { name: req.name });
        await em.flush();
      });
      return { ok: true };
    }),
);

export const syncSession = api(
  { expose: false, method: "POST", path: "/internal/reports/sessions" },
  async (req: {
    tenantId: string;
    eventId: string;
    teamId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    status: string;
    venue: string;
    homeAway: string | null;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, async (em) => {
        await upsert(
          em,
          RptSessionRow,
          { eventId: req.eventId },
          {
            tenantId: req.tenantId,
            teamId: req.teamId,
            title: req.title,
            startsAt: new Date(req.startsAt),
            endsAt: new Date(req.endsAt),
            status: req.status,
            venue: req.venue,
            homeAway: req.homeAway,
            updatedAt: new Date(),
          },
        );
        await em.flush();
      });
      return { ok: true };
    }),
);

/** The detailed register: every athlete's status (present / late / absent / excused) + RSVP. */
export const syncRegister = api(
  { expose: false, method: "POST", path: "/internal/reports/registers" },
  async (req: {
    tenantId: string;
    eventId: string;
    confirmed: boolean;
    marks: { athleteId: string; status: string; rsvp: string | null }[];
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) =>
        applyRegister(em, req.tenantId, req.eventId, req.confirmed, req.marks, new Date()),
      );
      return { ok: true };
    }),
);

export interface RptLeadSync {
  leadId: string;
  stage: string;
  source: string;
  sportKey: string | null;
  branchScopeId: string | null;
  trialBooked: boolean;
  registered: boolean;
  lostReason: string | null;
  createdAt: string;
}

/** A CRM lead's funnel facts (no contact details). Interim; `people.lead-changed` feeds it. */
export const syncLead = api(
  { expose: false, method: "POST", path: "/internal/reports/leads" },
  async (req: RptLeadSync & { tenantId: string }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyLead(em, req.tenantId, req));
      return { ok: true };
    }),
);

/** A staff member's (or payer's) display name + e-mail — schedule recipients, arrears. */
export const syncPerson = api(
  { expose: false, method: "POST", path: "/internal/reports/people" },
  async (req: {
    tenantId: string;
    userId: string;
    name: string;
    email: string;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyPerson(em, req.tenantId, req));
      return { ok: true };
    }),
);

export const syncSettings = api(
  { expose: false, method: "POST", path: "/internal/reports/settings" },
  async (req: { tenantId: string; timeZone: string; currency: string }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, async (em) => {
        await upsert(
          em,
          RptSettingsRow,
          { tenantId: req.tenantId },
          {
            timeZone: req.timeZone,
            currency: req.currency,
            updatedAt: new Date(),
          },
        );
        await em.flush();
      });
      return { ok: true };
    }),
);

/** The owners' event payloads, applied exactly as the subscriptions do (backfill + tests). */
export const ingestInvoice = api(
  { expose: false, method: "POST", path: "/internal/reports/ingest/invoice" },
  async (m: InvoiceChangedV1): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(m.tenantId, (em) => applyInvoiceChanged(em, m));
      return { ok: true };
    }),
);

export const ingestAttendance = api(
  { expose: false, method: "POST", path: "/internal/reports/ingest/attendance" },
  async (m: AttendanceSubmittedV1): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(m.tenantId, (em) => applyAttendanceSubmitted(em, m));
      return { ok: true };
    }),
);

export const ingestEnrollment = api(
  { expose: false, method: "POST", path: "/internal/reports/ingest/enrollment" },
  async (m: EnrollmentChangedV1): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(m.tenantId, (em) => applyEnrollmentChanged(em, m));
      return { ok: true };
    }),
);

export const ingestSession = api(
  { expose: false, method: "POST", path: "/internal/reports/ingest/session" },
  async (m: SessionChangedV1): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(m.tenantId, (em) => applySessionChanged(em, m));
      return { ok: true };
    }),
);
