import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { whenOverlaysIdle } from "./transition-gate";

/*
 * StackedOverlayProvider (≈ Medusa's StackedModalProvider): each overlay layer hosts
 * one, and the stacked layers declared inside it register here by id. The host learns
 * when any child is open so it can recede (greyed, pushed back by Sheet.NestedRoot).
 */

export interface StackedOverlayState {
  register(id: string): void;
  unregister(id: string): void;
  getIsOpen(id: string): boolean;
  /** Opening waits for any overlay animation to finish first. */
  setIsOpen(id: string, open: boolean): void;
  /** Depth of the host layer; stacked children sit at depth + 1. */
  depth: number;
}

const StackedContext = createContext<StackedOverlayState | null>(null);

export function StackedOverlayProvider({
  depth,
  onAnyOpenChange,
  children,
}: {
  depth: number;
  onAnyOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const [state, setState] = useState<Record<string, boolean>>({});

  const register = useCallback(
    (id: string) => setState((s) => (id in s ? s : { ...s, [id]: false })),
    [],
  );
  const unregister = useCallback(
    (id: string) =>
      setState((s) => {
        const { [id]: _gone, ...rest } = s;
        return rest;
      }),
    [],
  );
  const apply = useCallback(
    (id: string, open: boolean) => setState((s) => ({ ...s, [id]: open })),
    [],
  );

  const anyOpen = Object.values(state).some(Boolean);
  useEffect(() => onAnyOpenChange(anyOpen), [anyOpen, onAnyOpenChange]);

  const setIsOpen = useCallback(
    (id: string, open: boolean) => {
      if (!open) return apply(id, false);
      void whenOverlaysIdle().then(() => apply(id, true));
    },
    [apply],
  );

  const value = useMemo<StackedOverlayState>(
    () => ({ register, unregister, getIsOpen: (id) => state[id] ?? false, setIsOpen, depth }),
    [register, unregister, state, setIsOpen, depth],
  );
  return <StackedContext.Provider value={value}>{children}</StackedContext.Provider>;
}

/** Open / close stacked layers declared inside the current overlay. */
export function useStackedOverlay(): StackedOverlayState {
  const s = useContext(StackedContext);
  if (!s) throw new Error("useStackedOverlay must be used inside a drawer or focus sheet");
  return s;
}

export function useOptionalStackedOverlay(): StackedOverlayState | null {
  return useContext(StackedContext);
}
