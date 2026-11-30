/*
 * Native autolinking overrides (read by Expo autolinking at prebuild / pod install / Gradle).
 *
 * Intercom (ACA-2375): the SDK is linked only when a build carries all three Intercom keys, the
 * same condition as the config plugin in app.config.ts. Without them `Intercom.framework` (and its
 * own PrivacyInfo.xcprivacy) stays out of the iOS app and the Android library out of the APK, and
 * the runtime never loads the JS module (src/components/support-chat-runtime/support-chat-runtime.tsx, `intercomApiKey`).
 */
const { intercomLinked } = require("./scripts/intercom-linking.cjs");

module.exports = {
  dependencies: intercomLinked(process.env)
    ? {}
    : { "@intercom/intercom-react-native": { platforms: { ios: null, android: null } } },
};
