import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useInRouterContext, useSearchParams } from "react-router";

import { LAYER_PARAM, layersValue, parseLayers, withLayer } from "./drawer-model";
import { whenOverlaysIdle } from "./transition-gate";
import { useLatest } from "@/hooks/use-latest";

/*
 * StackedOverlayProvider (≈ Medusa's StackedModalProvider): each overlay layer hosts
 * one, and the stacked layers declared inside it register here by id. The host learns
 * when any child is open so it can recede (greyed, pushed back by Sheet.NestedRoot).
 *
 * Every open layer has an address (R1-39, ui.md 5g.3): `?layer=guardian` for the first stacked
 * layer, `?layer=guardian.edit` for two. A host opens the layer its address names when that layer
 * registers, so a refresh or a shared link rebuilds the stack; opening and closing keep the
 * address in step (replace, so Back leaves the drawer rather than undoing each layer).
 */

interface LayerAddress {
  layers: readonly string[];
  setLayers(next: readonly string[]): void;
}

function useRoutedAddress(): LayerAddress {
  const [params, setParams] = useSearchParams();
  const layers = parseLayers(params.get(LAYER_PARAM));
  const setLayers = useCallback(
    (next: readonly string[]) =>
      setParams(
        (p) => {
          const q = new URLSearchParams(p);
          const v = layersValue(next);
          if (v === null) q.delete(LAYER_PARAM);
          else q.set(LAYER_PARAM, v);
          return q;
        },
        { replace: true },
      ),
    [setParams],
  );
  return { layers, setLayers };
}

const NO_ADDRESS: LayerAddress = { layers: [], setLayers: () => {} };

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

type ProviderProps = {
  depth: number;
  onAnyOpenChange: (open: boolean) => void;
  children: ReactNode;
  /**
   * Whether this host's layers have a URL address (`?layer=`). A host that is not a route drawer
   * (the docked assistant panel) passes false: its layers would otherwise take slot 0, the one a
   * route drawer's stacked layers use, and a refresh would reopen the wrong layer (ACA-2436).
   */
  addressed?: boolean;
};

function RoutedProvider(props: ProviderProps) {
  return <StackedCore {...props} address={useRoutedAddress()} />;
}

export function StackedOverlayProvider({ addressed = true, ...props }: ProviderProps) {
  const inRouter = useInRouterContext();
  return inRouter && addressed ? (
    <RoutedProvider {...props} />
  ) : (
    <StackedCore {...props} address={NO_ADDRESS} />
  );
}

function StackedCore({
  depth,
  onAnyOpenChange,
  address,
  children,
}: ProviderProps & { address: LayerAddress }) {
  const index = depth - 1;
  const addressRef = useLatest(address);
  const [state, setState] = useState<Record<string, boolean>>({});

  const apply = useCallback(
    (id: string, open: boolean) => setState((s) => ({ ...s, [id]: open })),
    [],
  );
  const register = useCallback(
    (id: string) => {
      setState((s) => (id in s ? s : { ...s, [id]: false }));
      // The address names this layer: open it (a refresh, a shared link).
      if (addressRef.current.layers[index] === id)
        void whenOverlaysIdle().then(() => apply(id, true));
    },
    [addressRef, index, apply],
  );
  const unregister = useCallback(
    (id: string) =>
      setState((s) => {
        const { [id]: _gone, ...rest } = s;
        return rest;
      }),
    [],
  );
  const anyOpen = Object.values(state).some(Boolean);
  useEffect(() => onAnyOpenChange(anyOpen), [anyOpen, onAnyOpenChange]);

  const setIsOpen = useCallback(
    (id: string, open: boolean) => {
      const { layers, setLayers } = addressRef.current;
      if (!open) {
        if (layers[index] === id) setLayers(withLayer(layers, index, null));
        return apply(id, false);
      }
      void whenOverlaysIdle().then(() => {
        apply(id, true);
        setLayers(withLayer(addressRef.current.layers, index, id));
      });
    },
    [addressRef, apply, index],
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
