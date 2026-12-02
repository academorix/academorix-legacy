import {
  CREDIT_CAP_SETTING,
  videoAnalysisAllowance,
  withContractAllowance,
} from "@academorix/domain";
import { config, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { consumerRegistry, createSettingsClient, type SettingsClient } from "#lib/settings-client";
import { authAs } from "#lib/synthetic-auth";

/*
 * What the Video Analytics ledger is allowed to spend (ACA-2797), read the way ai read it
 * (platform/ai ledger.listener.ts `videoAllowance` / `academyVideoCap`, `ai.video.allowance`):
 *
 *   metering   `ai.video.allowance`, as the caller (the academy's layer applies). Off = a reserve
 *              writes nothing and answers `metered: false`.
 *   allowance  the plan's videos a month (`videoAnalysisAllowance`, tenancy's plan record), raised
 *              only by the operator's `ai.video.contractAllowance` figure.
 *   cap        the academy's own `billing.credits.video.academyCap` (settings; null / 0 = none).
 *
 * The flag keys stay ai's: an operator switches Video Analytics once, wherever its ledger runs.
 */

/** Call options for a read made as one academy (a cron), or the caller's own (none). */
type As = { authData: AuthData } | undefined;

/** Video Analytics metering (`ai.video.allowance`), read as the caller or `as`. */
export async function videoMeteringOn(as?: As): Promise<boolean> {
  return (await config.capabilityFlag({ key: "ai.video.allowance" }, as)).on;
}

/** The academy's plan videos a month, raised by an operator's contract figure. */
export async function planVideos(as?: As): Promise<number> {
  const p = await tenancy
    .planLimits(as)
    .catch(() => ({ plan: null, status: null, pinnedVersion: null }));
  const figure = await config
    .capabilityNumber({ key: "ai.video.contractAllowance" }, as)
    .then((r) => r.value)
    .catch(() => 0);
  return (
    withContractAllowance(videoAnalysisAllowance(p.plan, p.status, p.pinnedVersion), figure) ?? 0
  );
}

/** One academy's plan videos and whether a contract figure raised them (the operator's view). */
export async function planAndContractOf(
  tenantID: string,
): Promise<{ allowance: number; contract: boolean }> {
  const as = { authData: authAs({ tenantID, name: "Video Analytics" }) };
  const p = await tenancy
    .planLimits(as)
    .catch(() => ({ plan: null, status: null, pinnedVersion: null }));
  const figure = await config
    .capabilityNumber({ key: "ai.video.contractAllowance" }, as)
    .then((r) => r.value)
    .catch(() => 0);
  const plan = videoAnalysisAllowance(p.plan, p.status, p.pinnedVersion);
  const allowance = withContractAllowance(plan, figure) ?? plan;
  return { allowance, contract: allowance > plan };
}

let settingsClient: Promise<SettingsClient> | null = null;

/** The tenant-scope settings, cached per academy (dropped on `settings-changed`). */
export const getSettings = () =>
  (settingsClient ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

/** The academy's own monthly video cap (`billing.credits.video.academyCap`; null = none). */
export async function academyVideoCap(tenantId: string): Promise<number | null> {
  try {
    const v = await (await getSettings()).value(tenantId, CREDIT_CAP_SETTING.video);
    return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
