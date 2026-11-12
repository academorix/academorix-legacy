/*
 * @academorix/collaboration — spec 047's shared logic: the presence / live-document protocol,
 * the rules both ends apply (backoff, coalescing, dedupe, truncation, announcements, limits),
 * the keyed Yjs codec, and transport-agnostic client sessions. No UI, no platform code: the
 * console and the mobile app render their own components over `@academorix/api/react` hooks.
 */
export * from "./protocol";
export * from "./rules";
export * from "./base64";
export * from "./keyed-doc";
export * from "./site-doc";
export * from "./socket";
export * from "./presence-session";
export * from "./doc-session";
