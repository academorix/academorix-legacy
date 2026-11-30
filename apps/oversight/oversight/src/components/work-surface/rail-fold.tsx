import { useSidebar } from "@heroui-pro/react/sidebar";
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { RAIL_PIN_KEY, railOpenFor } from "@/functions/work-surface.function";

/*
 * The rail on a work surface (UI standard W1). Entering one folds the rail to its icons by
 * itself (the current page's icon stays marked); hovering the rail, focusing it or pressing the
 * top bar's menu button opens it over the content without pushing it; leaving the page gives the
 * person's own rail state back. "Keep the menu open" pins it for work surfaces only (remembered
 * on this device; ids and a flag, nothing else).
 *
 * The rail stays HeroUI Pro's Sidebar. What is added is the slot around it: while a work surface
 * is shown, the slot keeps the icon width in the page and the open rail lies over the content
 * from a fixed position (`.rail-slot` in `styles.css`), because Pro's sidebar only ever pushes.
 */

interface RailFoldState {
  /** The rail is open over the content (hover, focus or the button). */
  peek: boolean;
  /** Opened by the button or the keyboard: it stays until an outside press or Escape. */
  sticky: boolean;
  pinned: boolean;
}

const readPinned = () => {
  try {
    return window.localStorage.getItem(RAIL_PIN_KEY) === "1";
  } catch {
    return false;
  }
};

let state: RailFoldState = { peek: false, sticky: false, pinned: readPinned() };
const listeners = new Set<() => void>();
const set = (patch: Partial<RailFoldState>) => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const railFold = {
  open: (sticky: boolean) => set({ peek: true, sticky: sticky || state.sticky }),
  close: () => set({ peek: false, sticky: false }),
  toggle: () => (state.peek ? railFold.close() : railFold.open(true)),
  togglePin: () => {
    const pinned = !state.pinned;
    try {
      window.localStorage.setItem(RAIL_PIN_KEY, pinned ? "1" : "0");
    } catch {
      /* storage blocked: the pin holds for this visit */
    }
    set({ pinned, peek: false, sticky: false });
  },
};

export const useRailFold = (): RailFoldState =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );

/** Renders nothing: folds the rail on entering a work surface and gives it back on leaving. */
export function RailFold({ onSurface }: { onSurface: boolean }) {
  const { isOpen, isMobile, setOpen } = useSidebar();
  const fold = useRailFold();
  const now = useRef(isOpen);
  useEffect(() => {
    now.current = isOpen;
  }, [isOpen]);
  // The person's own state, kept while they are on a work surface.
  const own = useRef<boolean | null>(null);

  useEffect(() => {
    if (isMobile) return;
    if (onSurface) {
      if (own.current === null) own.current = now.current;
    } else if (own.current !== null) {
      setOpen(own.current);
      own.current = null;
      railFold.close();
    }
  }, [onSurface, isMobile, setOpen]);

  useEffect(() => {
    if (!onSurface || isMobile) return;
    setOpen(railOpenFor(true, false, fold.pinned) || fold.peek);
  }, [onSurface, isMobile, fold.pinned, fold.peek, setOpen]);

  // An outside press or Escape closes a rail the button opened.
  useEffect(() => {
    if (!onSurface || !fold.peek) return;
    const away = (e: Event) => {
      if (!(e.target as Element | null)?.closest?.(".rail-slot, [data-slot=rail-toggle]"))
        railFold.close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") railFold.close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [onSurface, fold.peek]);

  return null;
}

/** The place the rail sits in; on a work surface it keeps the icon width and lets the rail overlap. */
export function RailSlot({ onSurface, children }: { onSurface: boolean; children: ReactNode }) {
  const fold = useRailFold();
  const timer = useRef<number | undefined>(undefined);
  const enter = (e: PointerEvent<HTMLDivElement>) => {
    if (!onSurface || e.pointerType === "touch") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => railFold.open(false), 120);
  };
  const leave = () => {
    window.clearTimeout(timer.current);
    if (!onSurface) return;
    timer.current = window.setTimeout(() => {
      if (!state.sticky) railFold.close();
    }, 250);
  };
  const focus = (e: FocusEvent<HTMLDivElement>) => {
    if (onSurface && e.target.matches(":focus-visible")) railFold.open(true);
  };
  const blur = (e: FocusEvent<HTMLDivElement>) => {
    if (onSurface && !e.currentTarget.contains(e.relatedTarget)) railFold.close();
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div
      className="rail-slot max-md:hidden"
      data-peek={fold.peek || undefined}
      data-pinned={fold.pinned || undefined}
      data-surface={onSurface || undefined}
      onBlur={blur}
      onFocus={focus}
      onPointerEnter={enter}
      onPointerLeave={leave}
    >
      {children}
    </div>
  );
}
