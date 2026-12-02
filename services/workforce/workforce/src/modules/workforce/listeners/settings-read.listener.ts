import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { consumerRegistry, createSettingsClient, type SettingsClient } from "#lib/settings-client";
import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import type { MissingLocation } from "../functions/rules-clock.function";
import { presenceProofOf, type PresenceProofSetting } from "../functions/rules-presence";
import { RULED_MODES, type PlanRuleModes, type RuleMode } from "../functions/rules-plan";

/*
 * `workforce.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
 * request's own AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults
 * while the Settings Service is unreachable. A stored value outside its bounds falls back to the
 * default (the `*Of` coercers), so a bad row can never switch a check off.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _workforceSettingsCache = new Subscription(
  settingsChanged,
  "workforce-settings-cache",
  { handler: async (e) => (await getClient()).invalidate(e.tenantId) },
);

export const SETTING_KEYS = {
  needApproval: "workforce.swaps.needApproval",
  graceMinutes: "workforce.clock.graceMinutes",
  earlyMinutes: "workforce.clock.earlyMinutes",
  placeRadiusMeters: "workforce.clock.placeRadiusMeters",
  noticeDays: "workforce.leave.noticeDays",
  missingLocation: "workforce.clock.missingLocation",
  presenceProof: "workforce.clock.presenceProof",
  branchManagersSeeAll: "workforce.rota.branchManagersSeeAll",
  minRestHours: "workforce.rota.minRestHours",
  maxWeeklyHours: "workforce.rota.maxWeeklyHours",
  credentialRule: "workforce.rota.credentialRule",
  safeguardingLeadRule: "workforce.rota.safeguardingLeadRule",
  firstAiderRule: "workforce.rota.firstAiderRule",
  restRule: "workforce.rota.restRule",
} as const;

/** What a phone clock-in with no location reading at all does: flag it, or refuse it. */
export type { MissingLocation };

export interface WorkforceSettings {
  /** A swap or cover offer waits for a manager after the taker accepts (default true). */
  needApproval: boolean;
  /** Minutes after a shift starts before a clock-in is flagged late (0..120, default 15). */
  graceMinutes: number;
  /** Minutes before a shift starts that a clock-in is flagged early (0..240, default 30). */
  earlyMinutes: number;
  /** Metres from the venue pin that count as at the venue (50..1000, default 150). */
  placeRadiusMeters: number;
  /** Whole days of notice a leave request needs (0..60, default 0). */
  noticeDays: number;
  /** A phone clock-in with no location reading: "flag" (default) or "refuse" (stricter). */
  missingLocation: MissingLocation;
  /** A phone clock-in or -out without a presence proof: "optional" (default) records it, "require" refuses it (stricter). */
  presenceProof: PresenceProofSetting;
  /** Managers and viewers reach the whole academy's rota (default true); false: their own venues. */
  branchManagersSeeAll: boolean;
  /** Hours of rest between one person's shifts the plan check wants (0..24, default 10). */
  minRestHours: number;
  /** Hours one person may be planned in a local week (1..84, default 48). */
  maxWeeklyHours: number;
  /** A person on a shift whose credential safety won't clear: block (default) or warn. */
  credentialRule: RuleMode;
  /** A venue-day with no safeguarding lead: block (default) or warn. */
  safeguardingLeadRule: RuleMode;
  /** A venue-day with no first aider: warn (default) or block. */
  firstAiderRule: RuleMode;
  /** Less rest than `minRestHours`: warn (default) or block. */
  restRule: RuleMode;
  /** The four rules above as the plan check takes them. */
  rotaRules: PlanRuleModes;
}

export const DEFAULT_SETTINGS: WorkforceSettings = {
  needApproval: true,
  graceMinutes: 15,
  earlyMinutes: 30,
  placeRadiusMeters: 150,
  noticeDays: 0,
  missingLocation: "flag",
  presenceProof: "optional",
  branchManagersSeeAll: true,
  minRestHours: 10,
  maxWeeklyHours: 48,
  credentialRule: RULED_MODES.credential,
  safeguardingLeadRule: RULED_MODES.safeguardingLead,
  firstAiderRule: RULED_MODES.firstAider,
  restRule: RULED_MODES.rest,
  rotaRules: { ...RULED_MODES },
};

const whole = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;

/** A stored value that isn't true or false falls back to the default (a swap needs approval). */
export const needApprovalOf = (v: unknown): boolean =>
  typeof v === "boolean" ? v : DEFAULT_SETTINGS.needApproval;
export const graceMinutesOf = (v: unknown): number =>
  whole(v, 0, 120, DEFAULT_SETTINGS.graceMinutes);
export const earlyMinutesOf = (v: unknown): number =>
  whole(v, 0, 240, DEFAULT_SETTINGS.earlyMinutes);
export const placeRadiusOf = (v: unknown): number =>
  whole(v, 50, 1000, DEFAULT_SETTINGS.placeRadiusMeters);
export const noticeDaysOf = (v: unknown): number => whole(v, 0, 60, DEFAULT_SETTINGS.noticeDays);
/** Anything but "refuse" is "flag": an unknown stored value never starts refusing clock-ins. */
export const missingLocationOf = (v: unknown): MissingLocation =>
  v === "refuse" ? "refuse" : "flag";
export { presenceProofOf };
/** A stored value that isn't true or false falls back to the default (the whole academy's rota). */
export const branchManagersSeeAllOf = (v: unknown): boolean =>
  typeof v === "boolean" ? v : DEFAULT_SETTINGS.branchManagersSeeAll;
export const minRestHoursOf = (v: unknown): number =>
  whole(v, 0, 24, DEFAULT_SETTINGS.minRestHours);
export const maxWeeklyHoursOf = (v: unknown): number =>
  whole(v, 1, 84, DEFAULT_SETTINGS.maxWeeklyHours);
/** "block" or "warn"; anything else is the rule's default (the ruling), never a weaker check. */
const ruleOf = (v: unknown, fallback: RuleMode): RuleMode =>
  v === "block" || v === "warn" ? v : fallback;
export const credentialRuleOf = (v: unknown): RuleMode =>
  ruleOf(v, DEFAULT_SETTINGS.credentialRule);
export const safeguardingLeadRuleOf = (v: unknown): RuleMode =>
  ruleOf(v, DEFAULT_SETTINGS.safeguardingLeadRule);
export const firstAiderRuleOf = (v: unknown): RuleMode =>
  ruleOf(v, DEFAULT_SETTINGS.firstAiderRule);
export const restRuleOf = (v: unknown): RuleMode => ruleOf(v, DEFAULT_SETTINGS.restRule);

/** All fourteen values for an academy (`tenantId` = `a.tenantID`), each inside its bounds. */
export async function workforceSettings(tenantId: string): Promise<WorkforceSettings> {
  const c = await getClient();
  const [
    needApproval,
    graceMinutes,
    earlyMinutes,
    placeRadiusMeters,
    noticeDays,
    missingLocation,
    presenceProof,
    branchManagersSeeAll,
    minRestHours,
    maxWeeklyHours,
    credentialRule,
    safeguardingLeadRule,
    firstAiderRule,
    restRule,
  ] = await Promise.all([
    c.value(tenantId, SETTING_KEYS.needApproval),
    c.value(tenantId, SETTING_KEYS.graceMinutes),
    c.value(tenantId, SETTING_KEYS.earlyMinutes),
    c.value(tenantId, SETTING_KEYS.placeRadiusMeters),
    c.value(tenantId, SETTING_KEYS.noticeDays),
    c.value(tenantId, SETTING_KEYS.missingLocation),
    c.value(tenantId, SETTING_KEYS.presenceProof),
    c.value(tenantId, SETTING_KEYS.branchManagersSeeAll),
    c.value(tenantId, SETTING_KEYS.minRestHours),
    c.value(tenantId, SETTING_KEYS.maxWeeklyHours),
    c.value(tenantId, SETTING_KEYS.credentialRule),
    c.value(tenantId, SETTING_KEYS.safeguardingLeadRule),
    c.value(tenantId, SETTING_KEYS.firstAiderRule),
    c.value(tenantId, SETTING_KEYS.restRule),
  ]);
  const rotaRules: PlanRuleModes = {
    credential: credentialRuleOf(credentialRule),
    safeguardingLead: safeguardingLeadRuleOf(safeguardingLeadRule),
    firstAider: firstAiderRuleOf(firstAiderRule),
    rest: restRuleOf(restRule),
  };
  return {
    needApproval: needApprovalOf(needApproval),
    graceMinutes: graceMinutesOf(graceMinutes),
    earlyMinutes: earlyMinutesOf(earlyMinutes),
    placeRadiusMeters: placeRadiusOf(placeRadiusMeters),
    noticeDays: noticeDaysOf(noticeDays),
    missingLocation: missingLocationOf(missingLocation),
    presenceProof: presenceProofOf(presenceProof),
    branchManagersSeeAll: branchManagersSeeAllOf(branchManagersSeeAll),
    minRestHours: minRestHoursOf(minRestHours),
    maxWeeklyHours: maxWeeklyHoursOf(maxWeeklyHours),
    credentialRule: rotaRules.credential,
    safeguardingLeadRule: rotaRules.safeguardingLead,
    firstAiderRule: rotaRules.firstAider,
    restRule: rotaRules.rest,
    rotaRules,
  };
}
