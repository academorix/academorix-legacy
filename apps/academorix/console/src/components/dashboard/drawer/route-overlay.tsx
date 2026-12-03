import {
  createContext,
  useId,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  useBlocker,
  useLocation,
  useNavigate,
  useResolvedPath,
  useSearchParams,
  type To,
} from "react-router";

import { useHoldPageOutlet, usePageOutlet } from "@/components/platform/shell/page-outlet";
import { usePreferences } from "@/components/platform/preferences";
import { SubPageHeader } from "@/components/platform/sub-page-header";
import { useT } from "@/components/i18n/i18n";
import {
  inferLayout,
  pageHref,
  presentsAsPage,
  VIEW_PARAM,
  wantsPageView,
  type RouteLayout,
} from "./drawer-model";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { LayerProvider, useDiscardSpec, useLayerController, useOverlayLayer } from "./layer";
import { OverlaySheet } from "./overlay-sheet";
import { StackedOverlayProvider } from "./stacked-context";
import { useOverlayPlacement, type OverlaySize } from "./sizes";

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
 *
 * Records open in (R1-116, setting `appearance.recordOpen`): "A side panel" (default) is the
 * drawer above; "A full page" draws the SAME route as a page with Back (`SubPageHeader`). The
 * address is the same either way, and `?view=page` (what "Open in a new tab" links to) forces the
 * page. Routes that are not records keep their own layout: pass `layout` ("workSurface",
 * "wizard", "create"); a create / import route is recognised by its last path segment; focus
 * sheets are always full screen. Phones always get the full-height sheet.
 */

interface RouteOverlayState {
  /**
   * Close after a successful save — no unsaved-changes prompt — and go to `path`
   * (default: `prev`). The navigation carries `{ isSubmitSuccessful: true }`.
   */
  handleSuccess(path?: To): void;
  /** The route this overlay returns to. */
  prev: To;
  /**
   * The same record as a page (`?view=page`) while this drawer is a record peek; null for a work
   * surface, a wizard, a create flow, a page or a phone sheet. The head's "Open as a page" goes here.
   */
  pageView: string | null;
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
  pageView = null,
  children,
}: {
  prev: To;
  setTarget: (to: To, success: boolean) => void;
  pageView?: string | null;
  children: ReactNode;
}) {
  const layer = useOverlayLayer();
  const value = useMemo<RouteOverlayState>(
    () => ({
      prev,
      pageView,
      handleSuccess: (path) => {
        setTarget(path ?? prev, true);
        layer.forceClose();
      },
    }),
    [prev, setTarget, layer, pageView],
  );
  return <RouteOverlayContext.Provider value={value}>{children}</RouteOverlayContext.Provider>;
}

interface RouteOverlayProps {
  prev?: To;
  size: OverlaySize;
  ariaLabel?: string;
  /** The drawer's kind ("athlete"): its resized width is remembered under it. */
  kind?: string;
  /** What the route is; only "drawer" (a record) can be drawn as a page. */
  layout?: RouteLayout;
  /** A live preview pane beside the drawer (≥ 1024px; the drawer pushes it, no scrim between). */
  preview?: ReactNode;
  previewWidth?: number;
  children: ReactNode;
}

function PageBar({
  title,
  prev,
  className = "shrink-0 px-4 pt-3",
}: {
  title: string;
  prev: To;
  className?: string;
}) {
  const parent = useResolvedPath(prev);
  return <SubPageHeader className={className} fallback={parent.pathname} title={title} />;
}

/**
 * The inline record page's leave guard (R1-116): while the page's layer is dirty, Back, the rail
 * links and any in-app navigation away ask the same "Discard unsaved changes?" first. A save
 * (`handleSuccess`) navigates with `isSubmitSuccessful`, which passes. Only a pathname change asks.
 */
function InlinePageLeaveGuard() {
  const layer = useOverlayLayer();
  const discard = useDiscardSpec();
  const proceeding = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const ok = (l: { state: unknown }) =>
      Boolean((l.state as { isSubmitSuccessful?: boolean } | null)?.isSubmitSuccessful);
    if (ok(nextLocation) || ok(currentLocation)) return false;
    if (!layer.isDirtyNow()) return false;
    return currentLocation.pathname !== nextLocation.pathname;
  });
  return (
    <ConfirmDialog
      isOpen={blocker.state === "blocked"}
      spec={discard}
      onConfirm={() => {
        proceeding.current = true;
        layer.setDirty(false);
        blocker.proceed?.();
      }}
      onOpenChange={(open) => {
        if (open) return;
        if (!proceeding.current) blocker.reset?.();
        proceeding.current = false;
      }}
    />
  );
}

/**
 * A record drawn as a page inside the new shell (R1-116): portalled into the frame's page outlet,
 * so the rail and the top bar stay. Close and Back go to the parent route; the layer carries the
 * dirty flag and the discard prompt like a drawer does.
 */
function InlinePage({
  outlet,
  prev,
  title,
  children,
}: {
  outlet: HTMLElement;
  prev: To;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  const navigate = useNavigate();
  const target = useRef<{ to: To; success: boolean }>({ to: prev, success: false });
  const setTarget = useCallback((to: To, success: boolean) => {
    target.current = { to, success };
  }, []);
  const { layer, promptElement } = useLayerController({
    id,
    depth: 1,
    presentation: "page",
    size: "full",
    // rtl-physical: a full-size page layer covers the content, so its side never shows
    placement: "right",
    close: () => {
      const { to, success } = target.current;
      void navigate(to, {
        replace: true,
        state: success ? { isSubmitSuccessful: true } : undefined,
      });
    },
  });
  return createPortal(
    <section
      aria-label={title}
      className="flex min-h-0 flex-1 flex-col"
      data-overlay-presentation="page"
    >
      <LayerProvider layer={layer}>
        <StackedOverlayProvider depth={1} onAnyOpenChange={() => {}}>
          <SuccessBridge prev={prev} setTarget={setTarget}>
            <InlinePageLeaveGuard />
            <PageBar className="shrink-0 pb-2" prev={prev} title={title} />
            {children}
          </SuccessBridge>
        </StackedOverlayProvider>
      </LayerProvider>
      {promptElement}
    </section>,
    outlet,
  );
}

function RouteOverlay({
  prev = "..",
  size,
  ariaLabel,
  kind,
  layout,
  preview,
  previewWidth,
  children,
}: RouteOverlayProps) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
  const { prefs } = usePreferences();
  const phone = useOverlayPlacement() === "bottom";
  const routeLayout = layout ?? inferLayout(pathname);
  const asPage =
    !phone &&
    presentsAsPage(
      prefs.recordsOpenIn,
      routeLayout,
      size,
      1,
      wantsPageView(params.get(VIEW_PARAM)),
    );
  // A record peek (a drawer showing one record) can be opened as a page from its head (ACA-3773).
  const pageView =
    !phone && !asPage && presentsAsPage("page", routeLayout, size, 1)
      ? pageHref(`${pathname}${search}`)
      : null;
  const outlet = usePageOutlet()?.el ?? null;
  const inline = asPage && outlet !== null;
  useHoldPageOutlet(inline);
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

  if (inline && outlet) {
    return (
      <InlinePage outlet={outlet} prev={prev} title={ariaLabel ?? t("console.records.pageTitle")}>
        {children}
      </InlinePage>
    );
  }

  return (
    <OverlaySheet
      ariaLabel={ariaLabel}
      isOpen={open}
      kind={kind}
      presentation={asPage ? "page" : "overlay"}
      preview={preview}
      previewWidth={previewWidth}
      size={size}
      onExited={onExited}
      onOpenChange={(o) => {
        if (!o) setOpen(false);
      }}
    >
      <SuccessBridge pageView={pageView} prev={prev} setTarget={setTarget}>
        {asPage ? (
          <PageBar prev={prev} title={ariaLabel ?? t("console.records.pageTitle")} />
        ) : null}
        {children}
      </SuccessBridge>
    </OverlaySheet>
  );
}

/** A drawer bound to a route. `size`: md 560 (default) · lg 760 · xl 1040 (sm = md). */
export function RouteDrawer({
  size = "md",
  ...rest
}: Omit<RouteOverlayProps, "size"> & { size?: Exclude<OverlaySize, "full"> }) {
  return <RouteOverlay size={size} {...rest} />;
}

/** A full-screen focus sheet bound to a route — the home of stepped creates. */
export function RouteFocusSheet(props: Pick<RouteOverlayProps, "prev" | "ariaLabel" | "children">) {
  return <RouteOverlay layout="wizard" size="full" {...props} />;
}
