import { createContext, useContext, type ReactNode } from "react";

import { firstName } from "./kiosk-model";

/*
 * First names only on a wall (R1-33). Dashboard kiosk mode wraps what it shows in this provider;
 * any widget that prints a person's name goes through `KioskName` (or `useKioskName`), which
 * shortens it to the first name while a kiosk is open and leaves it whole everywhere else.
 */
const KioskNamesContext = createContext(false);

export function KioskNamesProvider({ children }: { children: ReactNode }) {
  return <KioskNamesContext.Provider value>{children}</KioskNamesContext.Provider>;
}

/** Is a kiosk showing this widget? */
export const useIsKiosk = (): boolean => useContext(KioskNamesContext);

/** The name to print: the first name in a kiosk, the whole name otherwise. */
export function useKioskName(): (full: string) => string {
  const kiosk = useContext(KioskNamesContext);
  return (full) => (kiosk ? firstName(full) : full);
}

export function KioskName({ name }: { name: string }) {
  const show = useKioskName();
  return <>{show(name)}</>;
}
