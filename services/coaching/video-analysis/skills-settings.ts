import { SKILL_CLIP_RETENTION_DAYS } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";

/*
 * `skills.*` Effective Values for the caller's academy (spec 049 Req 11): read with the request's
 * own AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults while the
 * Settings Service is unreachable.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

/** Drop a tenant's cached values (the subscription below; tests after a write). */
export async function forgetSkillsSettings(tenantId: string | null): Promise<void> {
  (await getClient()).invalidate(tenantId);
}

export const _skillsSettingsCache = new Subscription(
  settingsChanged,
  "video-skills-settings-cache",
  {
    handler: async (e) => {
      await forgetSkillsSettings(e.tenantId);
    },
  },
);

/** Other families see consented first names on leaderboards (default off: anonymous ranks). */
export async function showNames(tenantId: string): Promise<boolean> {
  return (await (await getClient()).value(tenantId, "skills.leaderboard.showNames")) === true;
}

/** Days a raw clip is kept after scoring (1–30, default 30). */
export async function clipRetentionDays(tenantId: string): Promise<number> {
  const v = await (await getClient()).value(tenantId, "skills.clips.retentionDays");
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= SKILL_CLIP_RETENTION_DAYS
    ? v
    : SKILL_CLIP_RETENTION_DAYS;
}
