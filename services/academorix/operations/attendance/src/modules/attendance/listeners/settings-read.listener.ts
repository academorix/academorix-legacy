// Academorix file contract:
// Purpose: settings read listener, part of the attendance module.
// Boundary: what settings-read.listener declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, toPublicId } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  FRESH_MS,
  type SettingsClient,
} from "#lib/settings-client";
import { settingsChanged } from "../../../../../../../platform/settings/src/infra/topics";
import { alertThreshold } from "../functions/absence-streak.function";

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
  {
    handler: async (e) => {
      (await getClient()).invalidate(e.tenantId);
      for (const k of nodeCache.keys())
        if (e.tenantId === null || k.startsWith(`${e.tenantId}|`)) nodeCache.delete(k);
    },
  },
);

/*
 * Keys an academy may set per branch (`attendance.defaultStatus`, `attendance.lateAfterMinutes`):
 * read at the session's team node, so the chain tenant → branch → … → team applies. Cached per
 * (tenant, team) like the tenant set; any failure (an archived team) answers the academy's value.
 */
const nodeCache = new Map<string, { at: number; values: Map<string, unknown> }>();
const NODE_CACHE_MAX = 500;

async function valueAt(tenantId: string, teamId: string | undefined, key: string) {
  if (!teamId) return (await getClient()).value(tenantId, key);
  const k = `${tenantId}|${teamId}`;
  const hit = nodeCache.get(k);
  if (hit && Date.now() - hit.at < FRESH_MS && hit.values.has(key)) return hit.values.get(key);
  try {
    const scope = `node:${toPublicId("scope", fromPublicId("team", teamId))}`;
    const { entries } = await settings.effectiveInternal({ scope });
    const values = new Map(entries.map((e) => [e.key, e.value]));
    if (nodeCache.size >= NODE_CACHE_MAX) nodeCache.clear();
    nodeCache.set(k, { at: Date.now(), values });
    if (values.has(key)) return values.get(key);
  } catch {
    // fall through to the academy's value
  }
  return (await getClient()).value(tenantId, key);
}

/** Unexcused absences in a row before an alert (2–10, default 2). */
export async function absenceAlertAfter(tenantId: string): Promise<number> {
  const v = await (await getClient()).value(tenantId, "attendance.absenceAlertAfter");
  return alertThreshold(v);
}

const intIn = (v: unknown, min: number, max: number, dflt: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : dflt;

/* Spec 057 V.27: `teamId` (the session's team) applies branch overrides. */

/** How a new register is prefilled: from RSVPs (default), everyone present or everyone absent. */
export async function attendanceDefaultStatus(
  tenantId: string,
  teamId?: string,
): Promise<"rsvp" | "present" | "absent"> {
  const v = await valueAt(tenantId, teamId, "attendance.defaultStatus");
  return v === "present" || v === "absent" ? v : "rsvp";
}

/** A check-in this many minutes after the start marks late (0–120, default 10). */
export async function lateAfterMinutes(tenantId: string, teamId?: string): Promise<number> {
  return intIn(await valueAt(tenantId, teamId, "attendance.lateAfterMinutes"), 0, 120, 10);
}

/** Hours after the start a coach may still change the register (1–720, default 24). */
export async function closeAfterHours(tenantId: string): Promise<number> {
  return intIn(await (await getClient()).value(tenantId, "attendance.closeAfterHours"), 1, 720, 24);
}
