import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/*
 * The page outlet (R1-116): a place in the new shell's content area where a record opened "as a
 * full page" is drawn, so the rail and the top bar stay. The frame renders `PageOutletSlot`
 * beside the page and hides the page (kept mounted, state intact) while a record page is shown.
 * Outside the new shell there is no outlet and a record page keeps drawing over the viewport.
 */

interface PageOutletState {
  el: HTMLElement | null;
  setEl(el: HTMLElement | null): void;
  active: number;
  /** Count one record page as shown; returns the release. */
  hold(): () => void;
}

const PageOutletContext = createContext<PageOutletState | null>(null);

export function PageOutletProvider({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(0);
  const hold = useCallback(() => {
    setActive((n) => n + 1);
    return () => setActive((n) => Math.max(0, n - 1));
  }, []);
  const value = useMemo(() => ({ el, setEl, active, hold }), [el, active, hold]);
  return <PageOutletContext.Provider value={value}>{children}</PageOutletContext.Provider>;
}

/** The outlet element and whether a record page is shown, or null outside the new shell. */
export function usePageOutlet(): PageOutletState | null {
  return useContext(PageOutletContext);
}

/** Wraps the page: it stays mounted and goes out of the layout while a record page is shown. */
export function PageOutletHide({ children }: { children: ReactNode }) {
  const outlet = usePageOutlet();
  const hidden = (outlet?.active ?? 0) > 0;
  return (
    <div
      className={hidden ? "hidden" : "contents"}
      data-page-hidden={hidden || undefined}
      inert={hidden || undefined}
    >
      {children}
    </div>
  );
}

/** Where the record page is drawn; empty (and out of the layout) otherwise. */
export function PageOutletSlot({ className }: { className?: string }) {
  const outlet = usePageOutlet();
  const setEl = outlet?.setEl;
  return (
    <div ref={setEl} className={`${className ?? ""} empty:hidden`} data-testid="page-outlet" />
  );
}

/** Registers a shown record page for as long as it is mounted. */
export function useHoldPageOutlet(enabled: boolean) {
  const hold = usePageOutlet()?.hold;
  useEffect(() => (enabled && hold ? hold() : undefined), [enabled, hold]);
}
