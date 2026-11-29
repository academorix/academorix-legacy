import { useOversightRead, useOversightWrite } from "./hooks";

/** Every change of a setting is also a line of the audit log. */
const CHANGED = ["settings", "audit"] as const;

/** How officials sign in: the directory, the certificate, groups, sync and the policy. */
export const useSignInSettings = (enabled = true) =>
  useOversightRead("settings", "getSignInSettings", undefined, { enabled });
export const useSaveSignInPolicy = () => useOversightWrite("saveSignInPolicy", CHANGED);
export const useRunSignInTest = () => useOversightWrite("runSignInTest", CHANGED);

/** The authority's brand: what is published, the draft, its address and its versions. */
export const useBrandSettings = (enabled = true) =>
  useOversightRead("settings", "getBrandSettings", undefined, { enabled });
export const useSaveBrandDraft = () => useOversightWrite("saveBrandDraft", ["settings"]);
/** A published brand changes the session's authority: the session is asked again. */
export const usePublishBrand = () => useOversightWrite("publishBrand", [...CHANGED, "session"]);
export const useDiscardBrandDraft = () => useOversightWrite("discardBrandDraft", ["settings"]);
export const useCheckBrandAddress = () => useOversightWrite("checkBrandAddress", ["settings"]);

export const useConnections = (enabled = true) =>
  useOversightRead("settings", "getConnections", undefined, { enabled });
export const useConnection = (id: string | null) =>
  useOversightRead("settings", "getConnection", { id: id ?? "" }, { enabled: id !== null });
export const useRetryConnection = () => useOversightWrite("retryConnection", CHANGED);
export const useAskToConnect = () => useOversightWrite("askToConnect", CHANGED);

/** The boundaries the authority brought to the map. */
export const useBoundaries = (enabled = true) =>
  useOversightRead("settings", "getBoundaries", undefined, { enabled });
/** Reads a chosen file and says what it holds. Nothing is stored. */
export const useInspectBoundaryFile = () => useOversightWrite("inspectBoundaryFile", []);
export const useImportBoundaries = () => useOversightWrite("importBoundaries", CHANGED);
export const useRemoveBoundaries = () => useOversightWrite("removeBoundaries", CHANGED);
/** The imported outlines inside the caller's reach: the map's "Planning zones" layer. */
export const usePlanningZones = (enabled = true) =>
  useOversightRead("settings", "getPlanningZones", undefined, { enabled });
