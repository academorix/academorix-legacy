/*
 * @academorix/collaboration — spec 047's shared logic: the presence / live-document protocol,
 * the rules both ends apply (backoff, coalescing, dedupe, truncation, announcements, limits),
 * the keyed Yjs codec, and transport-agnostic client sessions. No UI, no platform code: the
 * console and the mobile app render their own components over `@academorix/api/react` hooks.
 */
export * from "./protocol/protocol";
export * from "./protocol/rules";
export * from "./protocol/base64";
export * from "./sessions/keyed-doc";
export * from "./sessions/site-doc";
export * from "./protocol/socket";
export * from "./sessions/presence-session";
export * from "./doc-session";
