import {
  DEFAULT_AUTONOMY_POLICY,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
  validateAutonomyPolicy,
  validateRatioRules,
  type AutonomyPolicy,
  type RatioRule,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Safety's academy policy as `safety.*` keys — spec 049's Definitions File (data and pure
 * validators only): coach-to-athlete ratio rules, the pickup policy, independent-pickup autonomy
 * bands and the region that picks the band set. The values live in the Settings Service;
 * `./settings.ts` reads and writes them.
 *
 * Every key is `operatorOnly`: the editors are safety's own endpoints (`safety.manage`, each
 * with its own validation and audit; the ratio rules are also pushed to scheduling), which write
 * through the settings service's system move; the generic `PUT /settings/values` stays closed
 * to academy members. Nothing here is special-category data (no child, no case). The values are
 * `pii` (read with `console.access`) only so a family member cannot read the policy back from the
 * generic effective-values endpoint; history and audit mask them, safety audits its own changes.
 */

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  // Read by console staff (as `GET /safety/settings` was); not by families.
  sensitivity: "pii",
  viewPermission: "console.access",
  page: "safety",
  surfaces: ["console"],
} as const;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export default defineSettings("safety", {
  "safety.ratioRules": {
    type: "json",
    default: [...DEFAULT_RATIO_RULES],
    ...OWNED,
    i18n: { label: "setting.safety.ratioRules" },
    group: "ratios",
    order: 1,
    validate: (v) =>
      Array.isArray(v) && v.every(isObj)
        ? validateRatioRules(v as unknown as RatioRule[])
        : "must be a list of ratio rules",
  },
  "safety.pickupPolicy": {
    type: "json",
    default: { ...DEFAULT_PICKUP_POLICY },
    ...OWNED,
    i18n: { label: "setting.safety.pickupPolicy" },
    group: "pickup",
    order: 1,
    validate: (v) =>
      isObj(v) &&
      typeof v.requireCodeForNonGuardians === "boolean" &&
      Number.isInteger(v.codeTtlMinutes) &&
      (v.codeTtlMinutes as number) >= 15 &&
      (v.codeTtlMinutes as number) <= 24 * 60 &&
      (v.alertUserId === null || typeof v.alertUserId === "string")
        ? null
        : "needs requireCodeForNonGuardians, a code lifetime of 15 minutes to 24 hours and alertUserId",
  },
  "safety.autonomy": {
    type: "json",
    default: [DEFAULT_AUTONOMY_POLICY],
    ...OWNED,
    i18n: { label: "setting.safety.autonomy" },
    group: "pickup",
    order: 2,
    validate: (v) => {
      if (!Array.isArray(v) || !v.every((p) => isObj(p) && Array.isArray(p.bands)))
        return "must be a list of autonomy policies with bands";
      for (const p of v as AutonomyPolicy[]) {
        const why = validateAutonomyPolicy(p);
        if (why) return why;
      }
      return null;
    },
  },
  "safety.region": {
    type: "string",
    default: "default",
    ...OWNED,
    i18n: { label: "setting.safety.region" },
    group: "pickup",
    order: 3,
    validate: (v) => (/^[a-z][a-z0-9_-]{0,31}$/.test(String(v)) ? null : "must be a region key"),
  },
});
