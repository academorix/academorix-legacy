import { createContext, useContext } from "react";

/*
 * True under the new console frame (`console.shell.v2`, ConsoleShellV2 provides it). The shared
 * page parts (page title, welcome tour) read it so R1-10's moves — the "i" info card, the Setup
 * chip, the tour's one set of controls — apply to the new shell only; the old shell is untouched.
 */
const ShellV2Context = createContext(false);

export const ShellV2Provider = ShellV2Context.Provider;
export const useShellV2 = (): boolean => useContext(ShellV2Context);
