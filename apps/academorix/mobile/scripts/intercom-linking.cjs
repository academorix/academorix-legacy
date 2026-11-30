/*
 * The one rule for whether a build carries the Intercom SDK (ACA-2375): all three keys, set by a
 * human per EAS environment. Shared by react-native.config.js (autolinking), app.config.ts (the
 * config plugin) and the runtime guard (src/components/support-chat-runtime/support-chat-runtime.tsx).
 */
const INTERCOM_KEYS = [
  "EXPO_PUBLIC_INTERCOM_APP_ID",
  "EXPO_PUBLIC_INTERCOM_IOS_API_KEY",
  "EXPO_PUBLIC_INTERCOM_ANDROID_API_KEY",
];

/** True only when every Intercom key is a non-empty string. */
function intercomLinked(env) {
  return INTERCOM_KEYS.every((key) => typeof env[key] === "string" && env[key].trim().length > 0);
}

module.exports = { INTERCOM_KEYS, intercomLinked };
