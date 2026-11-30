/*
 * @academorix/collaboration — spec 047's shared logic: the presence / live-document protocol,
 * the rules both ends apply (backoff, coalescing, dedupe, truncation, announcements, limits),
 * the keyed Yjs codec, and transport-agnostic client sessions. No UI, no platform code: the
 * console and the mobile app render their own components over `@academorix/api/react` hooks.
 */
export * from "./core/protocol/protocol";
export * from "./core/protocol/rules";
export * from "./core/protocol/base64";
export * from "./core/sessions/keyed-doc";
export * from "./core/sessions/site-doc";
export * from "./core/protocol/socket";
export * from "./core/sessions/presence-session";
export * from "./core/doc-session";
