import { describe, expect, it } from "vitest";

import { isModulePrefix } from "../../../../settings/src/modules/settings/functions/module-prefix.function";
import {
  ADD_ON_TRIAL_DAYS_KEY,
  ADD_ON_TRIAL_SETTINGS_PREFIX,
} from "../modules/add_on/functions/add-on-trial-rule.function";
import tenancySettings from "../modules/tenancy/functions/settings.function";

/*
 * An academy's add-on trial read its length with the prefix `billing.addOns.`, which the settings
 * service refuses (one-segment module prefixes only), so every `POST /tenancy/add-ons/:addOn/trial`
 * failed. Pure: the prefix is held to the rule `tenantValuesInternal` enforces, and the key picked
 * from the entries sits under it and is declared.
 */

describe("the add-on trial's settings read", () => {
  it("passes a module prefix the settings service accepts", () => {
    expect(isModulePrefix(ADD_ON_TRIAL_SETTINGS_PREFIX)).toBe(true);
    expect(isModulePrefix("billing.addOns.")).toBe(false);
  });

  it("picks a declared key under that prefix", () => {
    expect(ADD_ON_TRIAL_DAYS_KEY).toBe("billing.addOns.trialDays");
    expect(ADD_ON_TRIAL_DAYS_KEY.startsWith(ADD_ON_TRIAL_SETTINGS_PREFIX)).toBe(true);
    expect(Object.keys(tenancySettings)).toContain(ADD_ON_TRIAL_DAYS_KEY);
  });
});
