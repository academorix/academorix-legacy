import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { attendanceSubmitted } from "../attendance/events";
import { invoiceChanged } from "../commerce/events";
import { athleteRegistered, enrollmentChanged } from "../people/events";
import { sessionChanged } from "../scheduling/events";
import { scopeChanged } from "../tenancy/events";
import {
  applyAthleteRegistered,
  applyAttendanceSubmitted,
  applyEnrollmentChanged,
  applyInvoiceChanged,
  applySessionChanged,
} from "./internal";
import { getOrm } from "./orm";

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

export const _invoices = new Subscription(invoiceChanged, "reports-invoices", {
  handler: async (m) => inTenant(m.tenantId, (em) => applyInvoiceChanged(em, m)),
});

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
      await em.execute(
        `UPDATE rpt_teams SET scope_path = ?::ltree || subpath(scope_path, nlevel(?::ltree))
          WHERE scope_path <@ ?::ltree`,
        [m.path, m.oldPath, m.oldPath],
      );
    });
  },
});
