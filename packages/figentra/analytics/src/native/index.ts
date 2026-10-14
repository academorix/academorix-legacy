/*
 * @academorix/analytics/native — React Native: <Trackable>, screen views, and the PostHog RN
 * adapter seam (a no-op until the app installs posthog-react-native and passes its client).
 */
export { Trackable, type NativeTrackableProps } from "./trackable";
export { posthogNativeAdapter, type PostHogNativeLike } from "../adapters/posthog-native";
export * from "../react";
