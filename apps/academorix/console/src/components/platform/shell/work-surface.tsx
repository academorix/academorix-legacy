import { Breadcrumbs } from "@heroui/react";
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
import { createPortal } from "react-dom";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useT } from "@/components/i18n/i18n";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { PHONE_HALF } from "@/components/dashboard/drawer/drawer-model";

import { PhoneSheet } from "./phone-sheet";
import {
  WORK_SHEET_QUERY,
  crumbsKey,
  currentView,
  declaredCrumbs,
  parsePin,
  pressRail,
  railState,
  viewsKey,
  type WorkView,
} from "./work-surface-model";

/*
 * The work-surface mode (UI standard W1 to W3, W12). A page that is a map, a plan, a 3D view or
 * an editor calls `useWorkSurface(...)`; for as long as it is mounted the shell
 *   W1 folds the rail to icons (hover or its button opens it over the content, pressing again
 *      pins it open and pushing, remembered for work surfaces only; leaving gives the person's
 *      own rail back),
 *   W2 hides the page header (the place is said once, in the top bar breadcrumb),
 *   W3 shows the views as one segmented control in the top bar, after the breadcrumb.
 * The top bar has two more slots for it: a declared breadcrumb (`crumbs`, said once in place of
 * the one derived from the path) and a tools slot after the views (`WorkSurfaceTools`, a portal,
 * so the page keeps its own state). Its panels rise as one bottom sheet below 1000 px
 * (`WorkSurfaceSheet`, W10). Desktop only: phones keep the bottom bar and the normal page.
 */

export interface WorkSurfaceOptions {
  /** The surface's views, shown in the top bar (W3). Omit for none. */
  views?: readonly WorkView[];
  view?: string;
  onView?: (id: string) => void;
  /** Hide the page header (W2). Default: when `views` or `crumbs` are given, so no switch is lost. */
  hideHeader?: boolean;
  /** The place in the top bar, in place of the derived breadcrumb (W2): "Website", "Home". */
  crumbs?: readonly string[];
}

interface Registration {
  views: readonly WorkView[];
  view: string | null;
  onView: (id: string) => void;
  hideHeader: boolean;
  crumbs: readonly string[] | null;
}

interface WorkSurfaceState {
  registration: Registration | null;
  register(next: Registration | null): void;
  /** The top bar's tools slot, once it is drawn. */
  toolsEl: HTMLElement | null;
  setToolsEl(el: HTMLElement | null): void;
}

const Ctx = createContext<WorkSurfaceState | null>(null);

export function WorkSurfaceProvider({ children }: { children: ReactNode }) {
  const [registration, register] = useState<Registration | null>(null);
  const [toolsEl, setToolsEl] = useState<HTMLElement | null>(null);
  const value = useMemo(
    () => ({ registration, register, toolsEl, setToolsEl }),
    [registration, toolsEl],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The registered work surface, or null (the frame and the top bar read this). */
export function useWorkSurfaceRegistration(): Registration | null {
  return useContext(Ctx)?.registration ?? null;
}

/** A page declares itself a work surface for as long as it is mounted. */
export function useWorkSurface(options: WorkSurfaceOptions = {}): void {
  const register = useContext(Ctx)?.register;
  const { views, view, hideHeader, onView, crumbs } = options;
  const onViewRef = useRef(onView);
  useEffect(() => {
    onViewRef.current = onView;
  });
  const key = viewsKey(views);
  const viewsRef = useRef<readonly WorkView[]>([]);
  useEffect(() => {
    viewsRef.current = views ?? [];
  });
  const crumbKey = crumbsKey(crumbs);
  const crumbsRef = useRef<readonly string[] | null>(null);
  useEffect(() => {
    crumbsRef.current = declaredCrumbs(crumbs);
  });
  const current = currentView(views ?? [], view);
  const hide = hideHeader ?? ((views?.length ?? 0) > 0 || declaredCrumbs(crumbs) !== null);
  useEffect(() => {
    if (!register) return;
    register({
      views: viewsRef.current,
      view: current,
      hideHeader: hide,
      onView: (id) => onViewRef.current?.(id),
      crumbs: crumbsRef.current,
    });
    return () => register(null);
    // `key` and `crumbKey` stand for the lists: new arrays with the same parts do not re-register.
  }, [register, key, crumbKey, current, hide]); // oxlint-disable-line react/exhaustive-effect-dependencies -- the keys stand for the lists
}

/** The declared breadcrumb (W2), drawn by the top bar in place of the derived one; else null. */
export function WorkSurfaceCrumbs({ label }: { label: string }) {
  const crumbs = useWorkSurfaceRegistration()?.crumbs;
  if (!crumbs) return null;
  return (
    <Breadcrumbs aria-label={label} className="min-w-0 shrink" data-testid="header-breadcrumb">
      {crumbs.map((part, i) => (
        <Breadcrumbs.Item key={`${i}:${part}`}>{part}</Breadcrumbs.Item>
      ))}
    </Breadcrumbs>
  );
}

/** The top bar's tools slot: an empty place the surface's tools are portalled into. */
export function WorkSurfaceToolsSlot() {
  const setToolsEl = useContext(Ctx)?.setToolsEl;
  return (
    <div
      ref={setToolsEl}
      className="flex shrink-0 items-center gap-1 empty:hidden"
      data-testid="work-surface-tools"
    />
  );
}

/**
 * A work surface's tools in the top bar, after its views (a zoom, a device switch). Rendered
 * through a portal, so they keep the page's state and context; outside the console shell, or
 * before the top bar is drawn, they render nothing.
 */
export function WorkSurfaceTools({ children }: { children: ReactNode }) {
  const el = useContext(Ctx)?.toolsEl ?? null;
  return el ? createPortal(children, el) : null;
}

/** True below 1000 px, where a work surface's panels rise as a bottom sheet (W10). */
export function useWorkSurfaceSheet(): boolean {
  return useMediaQuery(WORK_SHEET_QUERY);
}

/**
 * A work surface's panel as one bottom sheet (W10): peek, half and full, opening at half so the
 * surface stays in sight while its settings change.
 */
export function WorkSurfaceSheet({
  isOpen,
  onOpenChange,
  ariaLabel,
  testId,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  ariaLabel: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <PhoneSheet
      ariaLabel={ariaLabel}
      initial={PHONE_HALF}
      isOpen={isOpen}
      testId={testId}
      onOpenChange={onOpenChange}
    >
      {children}
    </PhoneSheet>
  );
}

/** The views as one segmented control (W3); nothing without views. */
export function WorkSurfaceViews() {
  const t = useT();
  const reg = useWorkSurfaceRegistration();
  if (!reg || reg.views.length === 0 || !reg.view) return null;
  return (
    <ViewSegment
      ariaLabel={t("console.shell.workSurface.views")}
      options={reg.views.map((v) => ({ id: v.id, label: v.label }))}
      size="sm"
      value={reg.view}
      onChange={reg.onView}
    />
  );
}

const PIN_KEY = "academorix.console.workSurface.railPinned";
/**
 * Hover intent for the rail peek (ACA-4070, the website editor flashed as the pointer crossed the
 * rail): the peek opens only after the pointer rests on the rail this long, and closes only after it
 * has been away this long, so passing over it never opens and shuts it.
 */
export const PEEK_OPEN_DELAY_MS = 250;
export const PEEK_CLOSE_DELAY_MS = 300;

/**
 * The frame's side of W1: Pro `sidebarOpen` and `onSidebarOpenChange`, the pointer handlers for
 * the hover peek, and the class that lets an open rail lie over the content.
 */
export function useWorkSurfaceRail(active: boolean) {
  const [personal, setPersonal] = useState(true);
  // A work surface (the website editor above all) starts with the rail pinned open until the person
  // unpins it; their choice is remembered.
  const [pinned, setPinned] = useState(() => {
    try {
      if (typeof window === "undefined") return true;
      const stored = window.localStorage.getItem(PIN_KEY);
      return stored === null ? true : parsePin(stored);
    } catch {
      return true;
    }
  });
  const [peekAsked, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPeekTimer = useCallback(() => {
    if (peekTimer.current !== null) clearTimeout(peekTimer.current);
    peekTimer.current = null;
  }, []);
  useEffect(() => clearPeekTimer, [clearPeekTimer]);
  // Leaving a work surface drops the peek.
  const peek = active && peekAsked;
  useEffect(() => {
    if (!active || !peek) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPeek(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, peek]);

  const { open, overlay } = railState({ active, personal, pinned, peek });

  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!active) {
        setPersonal(next);
        return;
      }
      const to = pressRail({ pinned, peek });
      clearPeekTimer();
      setPeek(to.peek);
      setPinned(to.pinned);
      try {
        window.localStorage.setItem(PIN_KEY, to.pinned ? "1" : "0");
      } catch {
        /* private mode: the pin lasts until reload */
      }
    },
    [active, pinned, peek, clearPeekTimer],
  );

  const onPointerEnter = useCallback(
    (e: React.PointerEvent) => {
      if (!active || pinned || e.pointerType !== "mouse") return;
      clearPeekTimer();
      peekTimer.current = setTimeout(() => setPeek(true), PEEK_OPEN_DELAY_MS);
    },
    [active, pinned, clearPeekTimer],
  );
  const onPointerLeave = useCallback(
    (e: React.PointerEvent) => {
      if (!active || pinned || e.pointerType !== "mouse") return;
      clearPeekTimer();
      peekTimer.current = setTimeout(() => setPeek(false), PEEK_CLOSE_DELAY_MS);
    },
    [active, pinned, clearPeekTimer],
  );

  return {
    open,
    onOpenChange,
    onPointerEnter,
    onPointerLeave,
    // The open rail keeps its folded footprint in the flow and lies over the content.
    overlayClass: overlay
      ? "[&_[data-slot=sidebar]]:relative [&_[data-slot=sidebar]]:z-30 [&_[data-slot=sidebar]]:-me-[calc(var(--sidebar-width,240px)-var(--sidebar-width-collapsed,48px))] [&_[data-slot=sidebar]]:shadow-overlay"
      : "",
  };
}
