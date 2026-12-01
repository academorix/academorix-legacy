import { describe, expect, it } from "vitest";

import notificationSettings from "../../../../../../../platform/notifications/src/modules/notifications/functions/settings-definitions.function";
import { isModulePrefix } from "../../../../../../../platform/settings/src/modules/settings/functions/module-prefix.function";
import {
  DIGEST_SETTING_KEYS,
  DIGEST_SETTINGS_PREFIX,
} from "../functions/weekly-digest-settings.function";

/*
 * The weekly digest read its schedule with the prefix `notifications.weeklyDigest.`, which the
 * settings service refuses (one-segment module prefixes only), so every read failed and every
 * academy got the default Sunday 18:00. Pure: the prefix is held to the rule `tenantValuesInternal`
 * enforces, and the keys picked from the entries sit under it and are declared.
 */

describe("the weekly digest's settings read", () => {
  it("passes a module prefix the settings service accepts", () => {
    expect(isModulePrefix(DIGEST_SETTINGS_PREFIX)).toBe(true);
    expect(isModulePrefix("notifications.weeklyDigest.")).toBe(false);
  });

  it("picks only declared keys under that prefix", () => {
    const keys = Object.values(DIGEST_SETTING_KEYS);
    expect(keys).toEqual([
      "notifications.weeklyDigest.day",
      "notifications.weeklyDigest.at",
      "notifications.weeklyDigest.assessEveryDays",
    ]);
    for (const key of keys) {
      expect(key.startsWith(DIGEST_SETTINGS_PREFIX)).toBe(true);
      expect(Object.keys(notificationSettings)).toContain(key);
    }
  });
});
