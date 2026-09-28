import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/*
 * The contract between a page and the console shell. A page declares how it wants to be
 * framed (`PageShell` does it for you); the shell sizes its content area to match and,
 * for a canvas page in Focus, collapses the primary sidebar to its icon rail.
 *
 *   page      — legacy frame: centred max-w-7xl column with padding (unmigrated pages)
 *   document  — same frame; PageShell narrows its own column to ≤720px
 *   list      — wide frame (max 1600px) so tables breathe
 *   canvas    — no frame: full-bleed, exactly the viewport height under the top bar
 */
export type ShellChrome = "page" | "document" | "list" | "canvas";

interface ShellLayoutValue {
  chrome: ShellChrome;
  setChrome(chrome: ShellChrome): void;
  /** The primary sidebar is collapsed to its icon rail by a page's Focus toggle. */
  focus: boolean;
  setFocus(focus: boolean): void;
}

const ShellLayoutContext = createContext<ShellLayoutValue | null>(null);

/** Owned by ConsoleShell. */
export function useShellLayoutState() {
  const [chrome, setChrome] = useState<ShellChrome>("page");
  const [focus, setFocus] = useState(false);
  const value = useMemo<ShellLayoutValue>(
    () => ({ chrome, setChrome, focus, setFocus }),
    [chrome, focus],
  );
  return value;
}

export function ShellLayoutProvider({
  value,
  children,
}: {
  value: ShellLayoutValue;
  children: ReactNode;
}) {
  return <ShellLayoutContext.Provider value={value}>{children}</ShellLayoutContext.Provider>;
}

/** The shell's layout state, or null outside the console shell (tests, sign-in). */
export function useShellLayout(): ShellLayoutValue | null {
  return useContext(ShellLayoutContext);
}

/**
 * Declare this page's chrome for as long as it is mounted. `focus` (canvas only)
 * collapses the primary sidebar; both reset when the page unmounts.
 */
export function useShellChrome(chrome: ShellChrome, focus = false) {
  const shell = useShellLayout();
  const setChrome = shell?.setChrome;
  const setFocus = shell?.setFocus;
  useLayoutEffect(() => {
    setChrome?.(chrome);
    return () => setChrome?.("page");
  }, [chrome, setChrome]);
  useLayoutEffect(() => {
    setFocus?.(focus);
    return () => setFocus?.(false);
  }, [focus, setFocus]);
}
