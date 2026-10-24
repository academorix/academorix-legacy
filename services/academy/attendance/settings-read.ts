import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";
import { alertThreshold } from "./absence-streak";

/*
 * `attendance.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
 * request's own AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults
 * while the Settings Service is unreachable.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _attendanceSettingsCache = new Subscription(
  settingsChanged,
  "attendance-settings-cache",
  { handler: async (e) => (await getClient()).invalidate(e.tenantId) },
);

/** Unexcused absences in a row before an alert (2–10, default 2). */
export async function absenceAlertAfter(tenantId: string): Promise<number> {
  const v = await (await getClient()).value(tenantId, "attendance.absenceAlertAfter");
  return alertThreshold(v);
}

const intIn = (v: unknown, min: number, max: number, dflt: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : dflt;

/*
 * Spec 057 V.27. shortcut: the academy's value only — a branch (node) override is not read yet;
 * read it per scope when a branch needs a different policy.
 */

/** How a new register is prefilled: from RSVPs (default), everyone present or everyone absent. */
export async function attendanceDefaultStatus(
  tenantId: string,
): Promise<"rsvp" | "present" | "absent"> {
  const v = await (await getClient()).value(tenantId, "attendance.defaultStatus");
  return v === "present" || v === "absent" ? v : "rsvp";
}

/** A check-in this many minutes after the start marks late (0–120, default 10). */
export async function lateAfterMinutes(tenantId: string): Promise<number> {
  return intIn(
    await (await getClient()).value(tenantId, "attendance.lateAfterMinutes"),
    0,
    120,
    10,
  );
}

/** Hours after the start a coach may still change the register (1–720, default 24). */
export async function closeAfterHours(tenantId: string): Promise<number> {
  return intIn(await (await getClient()).value(tenantId, "attendance.closeAfterHours"), 1, 720, 24);
}
