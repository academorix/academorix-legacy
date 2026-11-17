import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * API keys: the secret is in the answer of `createApiKey` and `rotateApiKey` once, and nowhere
 * else. A screen shows it once and never keeps it: both writes are withheld from the mutation
 * cache (`gcTime: 0`, `WITHHELD_CALLS`), so only the screen's own callback, promise or `data`
 * (dropped by `reset()` when its dialog closes) ever holds it. Keys are read from the settings root and
 * the map's rules show the key each exchange link is for, so both are asked again after a change.
 */
const CHANGED = ["settings", "map", "audit"] as const;

export const useApiKeys = (enabled = true) =>
  useOversightRead("settings", "listApiKeys", undefined, { enabled });
export const useCreateApiKey = () => useOversightWrite("createApiKey", CHANGED);
export const useRevokeApiKey = () => useOversightWrite("revokeApiKey", CHANGED);
export const useRotateApiKey = () => useOversightWrite("rotateApiKey", CHANGED);
