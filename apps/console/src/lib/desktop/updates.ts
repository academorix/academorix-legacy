import { invoke } from "./runtime";

/** The Tauri updater, through our commands (they answer "updates aren't set up" in a local build). */
export interface UpdateInfo {
  version: string;
}

export const checkForUpdate = () => invoke<UpdateInfo | null>("check_for_update");
export const installUpdate = () => invoke("install_update");

/** Update checks wait this long between launches' automatic runs (a manual check always runs). */
export const UPDATE_CHECK_EVERY_MS = 6 * 60 * 60_000;
