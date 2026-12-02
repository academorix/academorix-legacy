// Academorix file contract:
// Purpose: reminders action, part of the documents module.
// Boundary: what reminders.action declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  dueExpiryReminder,
  expiryReminderIntents,
  type NotificationIntent,
} from "@academorix/domain";
import { requestLog } from "@academorix/backend-kit/request-log";
import { toPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import log from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { authAs } from "#lib/synthetic-auth";
import { idempotencyStore } from "../../../infra/cache";
import { DocRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { careAthletes, notify, today } from "../services/views.service";
import { gate } from "../functions/gate.function";

/*
 * Expiry reminders at 30 / 14 / 7 / 0 days, once each: `runExpiryReminders` runs it now for the
 * caller's academy, `expiryRemindersDaily` is the endpoint of the generated cron (cron.ts). Both
 * are written by hand: the reminders open their own transactions around a cross-service call.
 */

async function remindTenant(
  tenantId: string,
  as: AuthData,
): Promise<{ sent: number; documents: number }> {
  const intents: NotificationIntent[] = [];
  const docs = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(DocRow, { expiresOn: { $ne: null }, state: { $ne: "archived" } }),
  );
  const kids = await careAthletes(
    docs.map((d) => d.athleteId),
    as,
  );
  let documents = 0;
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    for (const d0 of docs) {
      const d = await em.findOneOrFail(DocRow, { id: d0.id as never });
      const t = dueExpiryReminder(d.expiresOn ?? null, today(), d.remindersSent);
      if (t === null) continue;
      const x = kids.get(d.athleteId);
      d.remindersSent = [...d.remindersSent, t];
      documents++;
      intents.push(
        ...expiryReminderIntents({
          documentId: d.id,
          athleteId: d.athleteId,
          athleteFirstName: x?.firstName ?? d.athleteName.split(" ")[0]!,
          documentLabel: d.label ?? d.type.replace(/_/g, " "),
          expiresOn: d.expiresOn!,
          threshold: t,
          guardianUserIds: x?.guardianUserIds ?? [],
          at: new Date().toISOString(),
        }),
      );
    }
  });
  await notify(intents, as);
  return { sent: intents.length, documents };
}

/** The daily job, run now for the caller's academy (staff). */
export const runExpiryReminders = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/documents/reminders/run" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ sent: number; documents: number }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      requirePermission(a, "documents.manage", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "runExpiryReminders",
          key: req.idempotencyKey,
        },
        () => remindTenant(a.tenantID, a),
      );
    }),
);

export const expiryRemindersDaily = api(
  { expose: false, method: "POST", path: "/internal/documents/reminders/daily" },
  async (): Promise<{ tenants: number; sent: number }> => {
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every tenant for the cron
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, sent: 0 };
    for (const r of rows) {
      const tenantId = toPublicId("tenant", r.tenant_id);
      try {
        // No user: the job speaks as the system (tenant from here, never from input).
        const res = await remindTenant(
          tenantId,
          authAs({ tenantID: tenantId, name: "Document reminders" }),
        );
        out.tenants++;
        out.sent += res.sent;
      } catch (e) {
        requestLog(log, "documents", { tenantID: tenantId, activeScopePath: null }).error(
          "document reminders failed for a tenant",
          {
            error: e instanceof Error ? e.message : "unknown",
          },
        );
      }
    }
    return out;
  },
);
