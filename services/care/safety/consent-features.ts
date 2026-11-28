import {
  visibleConsentKinds,
  type ConsentCenterKind,
  type ConsentFeatureAnswers,
} from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { config, settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";

/*
 * Which consent kinds the academy's families are asked about (owner decision D3, 21 Nov 2026):
 * only the ones whose feature is on for this academy. The rule is `visibleConsentKinds`
 * (domain); this file reads the server's answers, as the caller, and fails closed: a flag that
 * cannot be read from the store, or whose read throws, counts as off, so its kind is hidden.
 *
 *   marketing         module `marketing`
 *   video_analysis    capability `video.analysis`
 *   skills_challenges capability `video.skillsChallenges`
 *   leaderboard_name  `video.skillsChallenges` AND the academy's `skills.leaderboard.showNames`
 *   ai                platform capability `ai.engine` (off in production by default)
 *
 * Photo, video, medical sharing and data sharing are always shown. Hiding is presentation of the
 * answer only: no stored decision is read differently, changed or cleared.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _consentFeaturesCache = new Subscription(
  settingsChanged,
  "safety-consent-features-cache",
  {
    handler: async (e) => {
      await forgetConsentFeatures(e.tenantId);
    },
  },
);

/** Drop a tenant's cached `skills.leaderboard.showNames` (tests, after a write). */
export async function forgetConsentFeatures(tenantId: string | null): Promise<void> {
  (await getClient()).invalidate(tenantId);
}

/** True only for an answer read from the flag store that says on (the default is not an answer). */
async function flagOn(read: () => Promise<{ on: boolean; source: "store" | "defaults" }>) {
  try {
    const r = await read();
    return r.on === true && r.source === "store";
  } catch {
    return false;
  }
}

async function namesOn(a: AuthData & { tenantID: string }): Promise<boolean> {
  try {
    return (await (await getClient()).value(a.tenantID, "skills.leaderboard.showNames")) === true;
  } catch {
    return false;
  }
}

export async function consentFeatureAnswers(
  a: AuthData & { tenantID: string },
): Promise<ConsentFeatureAnswers> {
  const as = { authData: a };
  const [marketing, videoAnalysis, skillsChallenges, ai, names] = await Promise.all([
    flagOn(() => config.moduleFlag({ key: "marketing" }, as)),
    flagOn(() => config.capabilityFlag({ key: "video.analysis" }, as)),
    flagOn(() => config.capabilityFlag({ key: "video.skillsChallenges" }, as)),
    flagOn(() => config.capabilityFlag({ key: "ai.engine" }, as)),
    namesOn(a),
  ]);
  return {
    marketing,
    videoAnalysis,
    skillsChallenges,
    leaderboardNames: skillsChallenges && names,
    ai,
  };
}

/** The kinds this caller's academy shows, in the consent centre's order. */
export async function visibleKindsFor(
  a: AuthData & { tenantID: string },
): Promise<ConsentCenterKind[]> {
  return visibleConsentKinds(await consentFeatureAnswers(a));
}
