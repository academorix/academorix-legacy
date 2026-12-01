#!/usr/bin/env node
/**
 * Check that app.json Android permissions match the Families-policy allow-list.
 *
 * The app targets children (under-13), so:
 *   - `com.google.android.gms.permission.AD_ID` MUST be in `blockedPermissions`
 *   - the foreground-service permissions MUST be in `blockedPermissions` (nothing in the app
 *     plays or records in the background; Play rejects a bundle that declares
 *     FOREGROUND_SERVICE_MEDIA_PLAYBACK without a declared use, ACA-2868)
 *   - `permissions` MUST only contain reviewed, allowed permissions
 *   - no media plugin may switch on background playback / recording (they add the foreground
 *     service permissions and a foreground service to the manifest)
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
  // On-device dictation (expo-speech-recognition) and the opt-in voice message (expo-audio),
  // both only after the user taps record; nothing records in the background.
  "android.permission.RECORD_AUDIO",
  "android.permission.READ_CALENDAR",
  "android.permission.WRITE_CALENDAR",
  "android.permission.USE_BIOMETRIC",
  "android.permission.USE_FINGERPRINT",
  // Gate check-in reads a band's UID (owner decision D-8); a normal permission, no data collected.
  "android.permission.NFC",
]);

const BLOCKED_PERMISSIONS = new Set([
  "com.google.android.gms.permission.AD_ID",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
]);

// Config-plugin options that would add a foreground service (and its permissions) on Android.
const BACKGROUND_OPTIONS = {
  "expo-video": ["supportsBackgroundPlayback"],
  "expo-audio": ["enableBackgroundPlayback", "enableBackgroundRecording"],
  "expo-av": ["enableBackgroundPlayback", "enableBackgroundRecording"],
};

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

  // AD_ID and the foreground-service permissions MUST be blocked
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

  // Media plugins must not enable background playback / recording
  for (const plugin of appJson.expo?.plugins ?? []) {
    const [name, options = {}] = Array.isArray(plugin) ? plugin : [plugin];
    for (const key of BACKGROUND_OPTIONS[name] ?? []) {
      if (options[key] === true) {
        errors.push(`Plugin ${name} sets ${key}: true (adds a foreground service)`);
      }
    }
  }

  // expo-audio defaults enableBackgroundPlayback to true, so it must be switched off explicitly
  const audio = (appJson.expo?.plugins ?? []).find(
    (p) => Array.isArray(p) && p[0] === "expo-audio",
  );
  if (audio && audio[1]?.enableBackgroundPlayback !== false) {
    errors.push("Plugin expo-audio must set enableBackgroundPlayback: false (its default is true)");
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
