import {
  clearanceReminderIntents,
  dueClearanceStep,
  type ClearanceStep,
  type NotificationIntent,
} from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager as Em } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { iam, notifications, safety, scheduling } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import { academyClock } from "../../lib/academy-time";
import { load, publishStatus } from "./api";
import { ClearanceReminderRow, ClearanceRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Clearance lifecycle (row 2.55, §14.3). `publishStatus` runs on writes only, so without this
 * an expired pre-participation clearance kept reading "valid" downstream. Daily, per academy:
 *   - 30 / 14 / 7 / 0 days before the latest pre-participation clearance expires, a reminder to
 *     medical staff (holders of `medical.profile.read`), and to the family on the day;
 *   - on the first day it reads `expired`, `medical-status-changed` (cause `clearance`) is
 *     republished so people / scheduling / studio flip the athlete to ineligible.
 * Each step runs once (`clearance_reminders`). Intents carry ids and the date only.
 */

// The academy-local day (CXF-014), not the UTC one.
const { academyToday } = academyClock(() => scheduling.scheduleCalendar());
const today = (): string => academyToday();

interface Due {
  athleteId: string;
  clearanceId: string;
  expiresOn: string;
  step: ClearanceStep;
}

/** Academies with a dated pre-participation clearance: ids only, read before any tenant is set. */
async function clearanceTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      "SELECT DISTINCT tenant_id::text AS tenant_id FROM clearances WHERE kind = 'pre_participation' AND expires_on IS NOT NULL",
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

function mark(em: Em, tenantId: string, clearanceId: string, step: ClearanceStep): void {
  em.create(ClearanceReminderRow, {
    id: `${clearanceId}:${step}`,
    tenantId: tenantId as never,
    clearanceId: clearanceId as never,
    step: String(step),
    sentAt: new Date(),
  });
}

/** One academy, as of `day`. A reminder is marked before it is sent: it never repeats. */
export async function runClearancesFor(
  tenantId: string,
  day = today(),
): Promise<{ reminders: number; lapsed: number }> {
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const dated = await em.find(ClearanceRow, {
      kind: "pre_participation",
      expiresOn: { $ne: null },
    });
    const recs = await load(
      em,
      dated.map((c) => c.athleteId),
    );
    const marks = dated.length
      ? await em.find(ClearanceReminderRow, {
          clearanceId: { $in: dated.map((c) => c.id) as never[] },
        })
      : [];
    const out: Due[] = [];
    for (const [athleteId, r] of recs) {
      // `load` orders newest first, so this is the clearance `dueClearanceStep` decides on.
      const pre = r.clearances.find((c) => c.kind === "pre_participation");
      if (!pre?.expiresOn) continue;
      const sent = marks.filter((m) => m.clearanceId === pre.id).map((m) => m.step);
      const step = dueClearanceStep(r.clearances, day, sent);
      if (step === null) continue;
      if (step !== "lapsed") mark(em, tenantId, pre.id, step);
      out.push({ athleteId, clearanceId: pre.id, expiresOn: pre.expiresOn, step });
    }
    return out;
  });

  // The lapse is marked only after the publish lands, so a failed publish retries tomorrow.
  let lapsed = 0;
  for (const d of due.filter((x) => x.step === "lapsed")) {
    await publishStatus(tenantId, d.athleteId, "clearance", day);
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) =>
      mark(em, tenantId, d.clearanceId, "lapsed"),
    );
    lapsed++;
  }

  const reminders = due.filter(
    (x): x is Due & { step: Exclude<ClearanceStep, "lapsed"> } => x.step !== "lapsed",
  );
  if (reminders.length) await remind(tenantId, reminders);
  return { reminders: reminders.length, lapsed };
}

async function remind(
  tenantId: string,
  due: (Due & { step: Exclude<ClearanceStep, "lapsed"> })[],
): Promise<void> {
  // No user: the job speaks as the system (tenant from here, never from input).
  const as = { authData: authAs({ tenantID: tenantId, name: "Medical clearances" }) };
  try {
    const { holders } = await iam.permissionHolders({ permission: "medical.profile.read" }, as);
    const onTheDay = due.filter((d) => d.step === 0).map((d) => d.athleteId);
    const family = new Map<string, string[]>();
    if (onTheDay.length)
      for (const x of (await safety.careContext({ athleteIds: onTheDay }, as)).athletes)
        family.set(x.id, [
          ...x.guardianUserIds,
          ...(x.athleteUserId && x.age >= 18 ? [x.athleteUserId] : []),
        ]);
    const at = new Date().toISOString();
    const intents: NotificationIntent[] = due.flatMap((d) =>
      clearanceReminderIntents({
        clearanceId: d.clearanceId,
        athleteId: d.athleteId,
        expiresOn: d.expiresOn,
        step: d.step,
        staffUserIds: holders.map((h) => h.userId),
        familyUserIds: family.get(d.athleteId) ?? [],
        at,
      }),
    );
    if (intents.length === 0) return;
    await notifications.emitIntents(
      {
        intents: intents.map((i) => ({
          category: i.category,
          kind: i.kind,
          dedupeKey: i.dedupeKey,
          recipientUserId: i.recipientUserId,
          athleteId: i.athleteId ?? null,
          title: i.title,
          body: i.body,
          createdAt: i.createdAt,
          data: i.data as unknown as Record<string, string | number | boolean | null>,
        })),
      },
      as,
    );
  } catch (e) {
    warn("medical: clearance reminders not handed off", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

export const runClearanceLifecycle = api(
  { expose: false, method: "POST", path: "/internal/medical/clearance-lifecycle/run" },
  async (req: {
    day?: string;
  }): Promise<{ tenants: number; reminders: number; lapsed: number }> => {
    const out = { tenants: 0, reminders: 0, lapsed: 0 };
    for (const t of await clearanceTenants())
      try {
        const r = await runClearancesFor(t, req.day);
        out.tenants++;
        out.reminders += r.reminders;
        out.lapsed += r.lapsed;
      } catch (e) {
        error("clearance lifecycle failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return out;
  },
);

export const clearanceLifecycleDaily = api(
  { expose: false, method: "POST", path: "/internal/medical/clearance-lifecycle/daily" },
  async (): Promise<{ tenants: number; reminders: number; lapsed: number }> =>
    runClearanceLifecycle({}),
);
