/*
 * ACA-2770: the trusted device's policy options, alone (no runtime import), so the settings
 * Definitions File (settings.ts, read by the Settings Service and `pnpm settings:gen`) can name them.
 * The rules are in trusted-device-rule.ts.
 */

/** The policy's options, strictest first (the settings' `rank` comparator reads them in this order). */
export const TRUSTED_DEVICE_DAY_OPTIONS = ["off", "7", "14", "30"] as const;
export type TrustedDeviceDaysOption = (typeof TRUSTED_DEVICE_DAY_OPTIONS)[number];

/** The longest a device is ever trusted, in days (the default ruling: members only, 30 days). */
export const TRUSTED_DEVICE_MAX_DAYS = 30;
export const TRUSTED_DEVICE_DEFAULT_OPTION: TrustedDeviceDaysOption = "30";
