import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import {
  attendanceHistoryImported,
  attendanceHistoryUndone,
  attendanceSubmitted,
  type AttendanceHistoryImportedV1,
  type AttendanceHistoryUndoneV1,
} from "../../../../../attendance/src/infra/topics";
import {
  invoiceChanged,
  paymentAttemptRecorded,
  refundChanged,
  type PaymentAttemptRecordedV1,
  type RefundChangedV1,
} from "../../../../../../pay/commerce/src/infra/topics";
import {
  athleteRegistered,
  enrollmentChanged,
  leadChanged,
  type LeadChangedV1,
} from "../../../../../people/src/infra/topics";
import {
  sessionChanged,
  sessionHistoryImported,
  sessionHistoryUndone,
  type SessionHistoryImportedV1,
  type SessionHistoryUndoneV1,
} from "../../../../../scheduling/src/infra/topics";
import {
  scopeChanged,
  staffChanged,
  teamChanged,
  type StaffChangedV1,
  type TeamChangedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import {
  applyAthleteRegistered,
  applyAttendanceHistoryImported,
  applyAttendanceHistoryUndone,
  applyAttendanceSubmitted,
  applyEnrollmentChanged,
  applyInvoiceChanged,
  applyLead,
  applyPerson,
  applyPaymentAttempt,
  applyRefundChanged,
  applySessionChanged,
  applySessionHistoryImported,
  applySessionHistoryUndone,
  applyTeam,
} from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { rebaseParams, rebaseSql } from "#lib/ltree";

/*
 * reports builds its read models from the owners' events — never by reading their
 * databases. Each handler is an idempotent upsert (at-least-once delivery).
 */

const inTenant = async (tenantId: string, fn: Parameters<typeof withTenant>[2]) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const _registers = new Subscription(attendanceSubmitted, "reports-attendance", {
  handler: async (m) => inTenant(m.tenantId, (em) => applyAttendanceSubmitted(em, m)),
});

export const _sessions = new Subscription(sessionChanged, "reports-sessions", {
  handler: async (m) => inTenant(m.tenantId, (em) => applySessionChanged(em, m)),
});

/** Handlers of the history-import feeds (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export const onSessionHistoryImported = async (m: SessionHistoryImportedV1) =>
  m.version === 1 ? inTenant(m.tenantId, (em) => applySessionHistoryImported(em, m)) : undefined;
export const onSessionHistoryUndone = async (m: SessionHistoryUndoneV1) =>
  m.version === 1 ? inTenant(m.tenantId, (em) => applySessionHistoryUndone(em, m)) : undefined;
export const onAttendanceHistoryImported = async (m: AttendanceHistoryImportedV1) =>
  m.version === 1 ? inTenant(m.tenantId, (em) => applyAttendanceHistoryImported(em, m)) : undefined;

export const _sessionHistory = new Subscription(sessionHistoryImported, "reports-session-history", {
  handler: onSessionHistoryImported,
});

export const _sessionHistoryUndone = new Subscription(
  sessionHistoryUndone,
  "reports-session-history-undone",
  { handler: onSessionHistoryUndone },
);

export const onAttendanceHistoryUndone = async (m: AttendanceHistoryUndoneV1) =>
  m.version === 1 ? inTenant(m.tenantId, (em) => applyAttendanceHistoryUndone(em, m)) : undefined;

export const _attendanceHistoryUndone = new Subscription(
  attendanceHistoryUndone,
  "reports-attendance-history-undone",
  { handler: onAttendanceHistoryUndone },
);

export const _attendanceHistory = new Subscription(
  attendanceHistoryImported,
  "reports-attendance-history",
  { handler: onAttendanceHistoryImported },
);

export const _invoices = new Subscription(invoiceChanged, "reports-invoices", {
  handler: async (m) => inTenant(m.tenantId, (em) => applyInvoiceChanged(em, m)),
});

/** Handler of `reports-refunds` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export const onRefundChanged = async (m: RefundChangedV1) =>
  m.version === 1 ? inTenant(m.tenantId, (em) => applyRefundChanged(em, m)) : undefined;

export const _refunds = new Subscription(refundChanged, "reports-refunds", {
  handler: onRefundChanged,
});

/** Handler of `reports-payment-attempts` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export const onPaymentAttempt = async (m: PaymentAttemptRecordedV1) =>
  m.version === 1 ? inTenant(m.tenantId, (em) => applyPaymentAttempt(em, m)) : undefined;

export const _paymentAttempts = new Subscription(
  paymentAttemptRecorded,
  "reports-payment-attempts",
  { handler: onPaymentAttempt },
);

export const _athletes = new Subscription(athleteRegistered, "reports-athletes", {
  handler: async (m) => inTenant(m.tenantId, (em) => applyAthleteRegistered(em, m)),
});

export const _enrollments = new Subscription(enrollmentChanged, "reports-enrollments", {
  handler: async (m) => inTenant(m.tenantId, (em) => applyEnrollmentChanged(em, m)),
});

export const _scopeMoves = new Subscription(scopeChanged, "reports-follow-scopes", {
  handler: async (m) => {
    if (m.kind !== "moved" || !m.oldPath) return;
    await inTenant(m.tenantId, async (em) => {
      const tenantUuid = fromPublicId("tenant", m.tenantId);
      await em.execute(
        `UPDATE rpt_teams SET scope_path = ${rebaseSql("scope_path")}
          WHERE tenant_id = ?::uuid AND scope_path <@ ?::ltree`,
        [...rebaseParams(m.oldPath!, m.path), tenantUuid, m.oldPath],
      );
    });
  },
});

// --- structure (tenancy) — replaces the interim `reports.syncTeam` / `syncPerson` feeds ---------

export async function onTeamChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const t = msg.team;
  await retryOnConflict(() =>
    inTenant(msg.tenantId, (em) =>
      applyTeam(em, msg.tenantId, {
        id: t.teamId,
        scopePath: t.scopePath,
        name: t.name,
        sportKey: t.sportKey,
        branchScopeId: t.branch?.scopeId ?? t.scopeId,
        branchName: t.branch?.name ?? "",
        capacity: t.capacity,
        coaches: t.coaches.map((c) => ({ id: c.staffId, name: c.name, title: c.title })),
        status: t.status,
      }),
    ),
  );
}

/** Staff names + work e-mail (schedule recipients); staff without a login or e-mail are skipped. */
export async function onStaffChanged(msg: StaffChangedV1): Promise<void> {
  if (msg.version !== 1 || !msg.staff.userId || !msg.staff.email) return;
  await retryOnConflict(() =>
    inTenant(msg.tenantId, (em) =>
      applyPerson(em, msg.tenantId, {
        userId: msg.staff.userId!,
        name: msg.staff.name,
        email: msg.staff.email!,
      }),
    ),
  );
}

export const _teams = new Subscription(teamChanged, "reports-teams", { handler: onTeamChanged });
export const _staff = new Subscription(staffChanged, "reports-staff", { handler: onStaffChanged });

/** people.lead-changed → the funnel read model (replaces the interim `reports.syncLead`). */
export async function onLeadChanged(msg: LeadChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await retryOnConflict(() => inTenant(msg.tenantId, (em) => applyLead(em, msg.tenantId, msg)));
}

export const _leads = new Subscription(leadChanged, "reports-leads", { handler: onLeadChanged });
