import { Subscription } from "encore.dev/pubsub";

import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../../platform/iam/src/modules/grants/events/events.event";
import {
  settingsChanged,
  type SettingsChangedV1,
} from "../../../../../../platform/settings/src/infra/topics";
import {
  staffChanged,
  type StaffChangedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { SHOW_ME_KEY } from "../services/site-coaches.service";
import { dropSiteData, siteChose } from "../actions/site-v2.action";

/*
 * The academy website's cache follows its coaches (content contract §4): a coach's own answer
 * changing, a chosen coach's staff record changing (they left) or a role revoked drops the
 * academy's cached live data (`siteDataCache`), so a withdrawal shows on the next render. Kept
 * apart from site-coaches.ts, which site-v2.ts imports (no import cycle).
 */

/** A coach changed their answer: drop the academy's cached live data (exported for tests). */
export async function onShowMeChanged(m: SettingsChangedV1): Promise<boolean> {
  if (m.key !== SHOW_ME_KEY || m.scope !== "user" || !m.tenantId) return false;
  await dropSiteData(m.tenantId);
  return true;
}

/** A chosen coach left or was saved (name, account): drop the cache (exported for tests). */
export async function onCoachStaffChanged(m: StaffChangedV1): Promise<boolean> {
  if (!(await siteChose(m.tenantId, m.staff.staffId))) return false;
  await dropSiteData(m.tenantId);
  return true;
}

/**
 * A role was revoked (perhaps the last staff role): drop the cache (exported for tests).
 * Idempotent (a second drop of a dropped entry changes nothing) and strict: a failed drop throws so
 * Pub/Sub retries, never swallowed (ACA-2929).
 */
export async function onCoachGrantChanged(m: GrantChangedV1): Promise<boolean> {
  if (m.version !== 1 || m.kind !== "revoked") return false;
  await dropSiteData(m.tenantId, { strict: true });
  return true;
}

export const _siteCoachAnswers = new Subscription(settingsChanged, "marketing-site-coach-answer", {
  handler: async (m) => void (await onShowMeChanged(m)),
});

export const _siteCoachStaff = new Subscription(staffChanged, "marketing-site-coach-staff", {
  handler: async (m) => void (await onCoachStaffChanged(m)),
});

export const _siteCoachRoles = new Subscription(grantChanged, "marketing-site-coach-role", {
  handler: async (m) => void (await onCoachGrantChanged(m)),
});
