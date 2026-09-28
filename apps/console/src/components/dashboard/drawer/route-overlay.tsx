import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, type To } from "react-router";

import { useOverlayLayer } from "./layer";
import { OverlaySheet } from "./overlay-sheet";
import type { OverlaySize } from "./sizes";

/*
 * Route-bound overlays, the Medusa way in React Router: the overlay is a child route
 * whose element renders over its parent (the parent renders `<Outlet />`). A hard
 * refresh or a shared link rebuilds the same stack — parent page, then the overlay.
 *
 *   RouteDrawer      (≈ RouteDrawer)      a right drawer (bottom sheet < 900px); edit forms,
 *                                         record detail. Sizes sm | md | lg | xl.
 *   RouteFocusSheet  (≈ RouteFocusModal)  full screen; multi-step creates (CreateFlow `focus`).
 *
 * Opening plays the entry animation (mounted closed, then opened). Closing plays the exit
 * animation, THEN navigates to `prev` (default: the parent route) with `replace`, so
 * Back doesn't reopen what was just dismissed. A route overlay inside another route
 * overlay (branch → edit) nests as a stacked sheet automatically.
 */

interface RouteOverlayState {
  /**
   * Close after a successful save — no unsaved-changes prompt — and go to `path`
   * (default: `prev`). The navigation carries `{ isSubmitSuccessful: true }`.
   */
  handleSuccess(path?: To): void;
  /** The route this overlay returns to. */
  prev: To;
}

const RouteOverlayContext = createContext<RouteOverlayState | null>(null);

export function useRouteOverlay(): RouteOverlayState {
  const c = useContext(RouteOverlayContext);
  if (!c) throw new Error("useRouteOverlay must be used inside a RouteDrawer or RouteFocusSheet");
  return c;
}

export function useOptionalRouteOverlay(): RouteOverlayState | null {
  return useContext(RouteOverlayContext);
}

function SuccessBridge({
  prev,
  setTarget,
  children,
}: {
  prev: To;
  setTarget: (to: To, success: boolean) => void;
  children: ReactNode;
}) {
  const layer = useOverlayLayer();
  const value = useMemo<RouteOverlayState>(
    () => ({
      prev,
      handleSuccess: (path) => {
        setTarget(path ?? prev, true);
        layer.forceClose();
      },
    }),
    [prev, setTarget, layer],
  );
  return <RouteOverlayContext.Provider value={value}>{children}</RouteOverlayContext.Provider>;
}

function RouteOverlay({
  prev = "..",
  size,
  ariaLabel,
  children,
}: {
  prev?: To;
  size: OverlaySize;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const target = useRef<{ to: To; success: boolean }>({ to: prev, success: false });

  // Mount closed, then open: the entry animation plays even on a hard refresh.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const setTarget = useCallback((to: To, success: boolean) => {
    target.current = { to, success };
  }, []);

  const onExited = () => {
    const { to, success } = target.current;
    void navigate(to, { replace: true, state: success ? { isSubmitSuccessful: true } : undefined });
  };

  return (
    <OverlaySheet
      ariaLabel={ariaLabel}
      isOpen={open}
      size={size}
      onExited={onExited}
      onOpenChange={(o) => {
        if (!o) setOpen(false);
      }}
    >
      <SuccessBridge prev={prev} setTarget={setTarget}>
        {children}
      </SuccessBridge>
    </OverlaySheet>
  );
}

/** A drawer bound to a route. `size`: sm 400 · md 560 (default) · lg 760 · xl 1040. */
export function RouteDrawer({
  size = "md",
  ...rest
}: {
  prev?: To;
  size?: Exclude<OverlaySize, "full">;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return <RouteOverlay size={size} {...rest} />;
}

/** A full-screen focus sheet bound to a route — the home of stepped creates. */
export function RouteFocusSheet(props: { prev?: To; ariaLabel?: string; children: ReactNode }) {
  return <RouteOverlay size="full" {...props} />;
}
