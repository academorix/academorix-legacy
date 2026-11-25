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

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useT } from "@/lib/i18n";

import {
  currentView,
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
 * Desktop only: phones keep the bottom bar and the normal page.
 */

export interface WorkSurfaceOptions {
  /** The surface's views, shown in the top bar (W3). Omit for none. */
  views?: readonly WorkView[];
  view?: string;
  onView?: (id: string) => void;
  /** Hide the page header (W2). Default: when `views` are given, so no switch is lost. */
  hideHeader?: boolean;
}

interface Registration {
  views: readonly WorkView[];
  view: string | null;
  onView: (id: string) => void;
  hideHeader: boolean;
}

interface WorkSurfaceState {
  registration: Registration | null;
  register(next: Registration | null): void;
}

const Ctx = createContext<WorkSurfaceState | null>(null);

export function WorkSurfaceProvider({ children }: { children: ReactNode }) {
  const [registration, register] = useState<Registration | null>(null);
  const value = useMemo(() => ({ registration, register }), [registration]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The registered work surface, or null (the frame and the top bar read this). */
export function useWorkSurfaceRegistration(): Registration | null {
  return useContext(Ctx)?.registration ?? null;
}

/** A page declares itself a work surface for as long as it is mounted. */
export function useWorkSurface(options: WorkSurfaceOptions = {}): void {
  const register = useContext(Ctx)?.register;
  const { views, view, hideHeader, onView } = options;
  const onViewRef = useRef(onView);
  useEffect(() => {
    onViewRef.current = onView;
  });
  const key = viewsKey(views);
  const viewsRef = useRef<readonly WorkView[]>([]);
  useEffect(() => {
    viewsRef.current = views ?? [];
  });
  const current = currentView(views ?? [], view);
  const hide = hideHeader ?? (views?.length ?? 0) > 0;
  useEffect(() => {
    if (!register) return;
    register({
      views: viewsRef.current,
      view: current,
      hideHeader: hide,
      onView: (id) => onViewRef.current?.(id),
    });
    return () => register(null);
    // `key` stands for the view list: a new array with the same views does not re-register.
  }, [register, key, current, hide]); // oxlint-disable-line react/exhaustive-effect-dependencies -- `key` stands for the list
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
 * The frame's side of W1: Pro `sidebarOpen` and `onSidebarOpenChange`, the pointer handlers for
 * the hover peek, and the class that lets an open rail lie over the content.
 */
export function useWorkSurfaceRail(active: boolean) {
  const [personal, setPersonal] = useState(true);
  const [pinned, setPinned] = useState(() => {
    try {
      return typeof window === "undefined" ? false : parsePin(window.localStorage.getItem(PIN_KEY));
    } catch {
      return false;
    }
  });
  const [peekAsked, setPeek] = useState(false);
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
      setPeek(to.peek);
      setPinned(to.pinned);
      try {
        window.localStorage.setItem(PIN_KEY, to.pinned ? "1" : "0");
      } catch {
        /* private mode: the pin lasts until reload */
      }
    },
    [active, pinned, peek],
  );

  const onPointerEnter = useCallback(
    (e: React.PointerEvent) => {
      if (active && !pinned && e.pointerType === "mouse") setPeek(true);
    },
    [active, pinned],
  );
  const onPointerLeave = useCallback(
    (e: React.PointerEvent) => {
      if (active && !pinned && e.pointerType === "mouse") setPeek(false);
    },
    [active, pinned],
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
