import { CONSOLE_ROLE_KEYS } from "@academorix/iam";

import { useConsoleSession } from "@/lib/console-session";

import { deskPersona, heldConsoleRoles } from "./desk-model";

/* The Desk's session glue, loaded with the console gate (the Desk frame itself is lazy). */

/** Asks the Desk page's search bar to take the keyboard (F2, or arriving from another area). */
export const FOCUS_DESK_SEARCH = "academorix:desk-search";
const FULL_CONSOLE_KEY = "academorix.desk.fullConsole";

export function useDeskPersona() {
  return deskPersona(heldConsoleRoles(useConsoleSession().me, CONSOLE_ROLE_KEYS));
}

/** This tab chose the full console over the Desk landing ("Open full console"). */
export function wantsFullConsole(): boolean {
  try {
    return sessionStorage.getItem(FULL_CONSOLE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setFullConsole(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(FULL_CONSOLE_KEY, "1");
    else sessionStorage.removeItem(FULL_CONSOLE_KEY);
  } catch {
    /* private mode: the Desk stays the landing */
  }
}
