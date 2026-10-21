#!/usr/bin/env node
/**
 * Check that app.json Android permissions match the Families-policy allow-list.
 *
 * The app targets children (under-13), so:
 *   - `com.google.android.gms.permission.AD_ID` MUST be in `blockedPermissions`
 *   - `permissions` MUST only contain reviewed, allowed permissions
 *
 * Adding a permission needs a Families-policy and Data-safety review, then update this list.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const appJsonPath = join(dir, "..", "app.json");

// Permissions that have been reviewed and are allowed in the Families-policy build.
// Adding a permission needs a Families-policy and Data-safety review, then update this list.
const ALLOWED_PERMISSIONS = new Set([
  "android.permission.CAMERA",
  "android.permission.READ_CALENDAR",
  "android.permission.WRITE_CALENDAR",
  "android.permission.USE_BIOMETRIC",
  "android.permission.USE_FINGERPRINT",
  // Gate check-in reads a band's UID (owner decision D-8); a normal permission, no data collected.
  "android.permission.NFC",
]);

const BLOCKED_PERMISSIONS = new Set(["com.google.android.gms.permission.AD_ID"]);

try {
  const appJson = JSON.parse(readFileSync(appJsonPath, "utf8"));
  const android = appJson.expo?.android;

  if (!android) {
    console.error("app.json missing expo.android section");
    process.exit(1);
  }

  const blocked = new Set(android.blockedPermissions ?? []);
  const permissions = new Set(android.permissions ?? []);

  const errors = [];

  // AD_ID MUST be blocked
  for (const p of BLOCKED_PERMISSIONS) {
    if (!blocked.has(p)) {
      errors.push(`blockedPermissions missing required entry: ${p}`);
    }
  }

  // Blocklist enforcement: nothing in blockedPermissions should appear in permissions
  for (const p of blocked) {
    if (permissions.has(p)) {
      errors.push(`Permission ${p} is in both blockedPermissions and permissions`);
    }
  }

  // All listed permissions must be in the allow-list
  for (const p of permissions) {
    if (!ALLOWED_PERMISSIONS.has(p)) {
      errors.push(`Permission ${p} not in allow-list; adding requires review`);
    }
  }

  if (errors.length > 0) {
    console.error("\nAndroid permission check failed:\n");
    for (const e of errors) {
      console.error(`  - ${e}`);
    }
    console.error("\nUpdate app.json or the allow-list in scripts/check-android-permissions.mjs");
    process.exit(1);
  }

  console.log(
    `Android permissions OK: ${permissions.size} allowed, ${blocked.size} blocked, ` +
      `${ALLOWED_PERMISSIONS.size} in allow-list`,
  );
  process.exit(0);
} catch (e) {
  console.error("Failed to read or parse app.json:", e.message);
  process.exit(1);
}
