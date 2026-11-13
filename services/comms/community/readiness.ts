import {
  communityReadiness as readinessRule,
  communityReadinessReason,
  type CommunityReadinessGap,
} from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { moderatorIds, sendNotices } from "./notify";
import { settingsFor } from "./settings-read";

/*
 * The release gate in code (PR 874, item 2): a moderation contact and at least one safeguarding
 * lead (`community.oversee`) before members can post. Read per academy, kept 60 seconds. A rota
 * lookup that fails counts as no lead: posting pauses rather than going on unwatched.
 */

const TTL_MS = 60_000;
const leads = new Map<string, { n: number; at: number }>();

async function leadCount(tenantId: string, as?: { authData: AuthData }): Promise<number> {
  const hit = leads.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.n;
  let n = 0;
  try {
    // The rota Settings → Safeguarding shows (iam's `dsl` grants, kept in safety).
    n = (await safety.dslRotaMembers(as)).userIds.length;
  } catch {
    n = 0;
  }
  leads.set(tenantId, { n, at: Date.now() });
  if (leads.size > 5000) leads.delete(leads.keys().next().value!);
  return n;
}

export interface Readiness {
  ready: boolean;
  missing: CommunityReadinessGap[];
}

export async function readinessOf(
  tenantId: string,
  moderationContact: string,
  as?: { authData: AuthData },
): Promise<Readiness> {
  return readinessRule({
    moderationContact,
    safeguardingLeads: await leadCount(tenantId, as),
  });
}

/**
 * The academy's moderators (`community.moderate`: owners, admins and anyone else the academy gave
 * it) hear once a day that posting is paused, and why.
 */
export async function tellPaused(tenantId: string, missing: readonly string[]): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  await sendNotices([
    {
      kind: "readiness_missing",
      recipientUserIds: await moderatorIds(""),
      dedupe: `${tenantId}:${day}`,
      data: { missing: missing.join(",") },
    },
  ]);
}

/** Tests: drop the cached rota counts. */
export const resetReadinessCache = () => leads.clear();

// --- endpoints ----------------------------------------------------------------------------------------

/**
 * What the academy still needs before its community can take new content — for the console's
 * community settings, which an owner or admin prepares before the community is switched on. The
 * one community endpoint that answers while the module is off: it reveals no community content,
 * only whether two settings exist.
 */
export const communityReadiness = api(
  { expose: true, auth: true, method: "GET", path: "/community/readiness" },
  async (): Promise<{ ready: boolean; missing: CommunityReadinessGap[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.view", null) && !can(a, "community.moderate", null))
        throw APIError.permissionDenied("missing permission settings.tenant.view");
      const s = await settingsFor(a.tenantID);
      return readinessOf(a.tenantID, s.moderationContact);
    }),
);

/**
 * The same answer for config, before an operator switches the community on for an academy: the
 * switch is refused until both exist. Called with the operator's AuthData for that academy.
 */
export const readinessForSwitch = api(
  { expose: false, auth: true, method: "POST", path: "/internal/community/readiness" },
  async (): Promise<{ ready: boolean; missing: CommunityReadinessGap[]; reason: string }> =>
    guard(async () => {
      const a = tenantCaller();
      leads.delete(a.tenantID);
      const s = await settingsFor(a.tenantID);
      const r = await readinessOf(a.tenantID, s.moderationContact);
      return { ...r, reason: r.ready ? "" : communityReadinessReason(r.missing) };
    }),
);
