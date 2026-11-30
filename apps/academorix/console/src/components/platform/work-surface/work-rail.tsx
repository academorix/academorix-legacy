import { Pin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useT } from "@/components/i18n/i18n";

/*
 * The rail on a work surface (rule W1). It folds to icons by itself when the page declares
 * `useWorkSurface()`; hovering it, or its button in the top bar, opens the full menu OVER the
 * content (nothing is pushed); leaving closes it. "Keep open" pins it: the rail then stays
 * expanded on work surfaces (and only there, per person in this browser; storage failures are
 * ignored). Unpinning, or leaving the page, hands the person's own rail state back untouched.
 */

const PIN_KEY = "academorix.console.rail.workSurface.pinned";
const HOVER_IN_MS = 120;
const HOVER_OUT_MS = 200;

function readPinned(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writePinned(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    /* storage blocked: the pin holds for this visit only */
  }
}

/*
 * A work surface may keep the pin on the server too (the Website editor does, per person): it asks
 * for a pin with `requestWorkRailPin` and hears every change through `onWorkRailPinned`. Plain
 * window events, so the shell and a page never import each other.
 */
const PIN_REQUEST = "academorix:work-rail-pin";
const PIN_CHANGED = "academorix:work-rail-pinned";
let lastPinned: boolean | null = null;

/** Ask the shell to pin (true) or unpin (false) the rail on work surfaces. */
export function requestWorkRailPin(on: boolean): void {
  window.dispatchEvent(new CustomEvent<boolean>(PIN_REQUEST, { detail: on }));
}

/** The pin as the shell last reported it (null before the shell has said). */
export function getWorkRailPinned(): boolean | null {
  return lastPinned;
}

/** Hear the pin change (by the person, or by `requestWorkRailPin`); returns the unsubscribe. */
export function onWorkRailPinned(listener: (pinned: boolean) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<boolean>).detail === true);
  window.addEventListener(PIN_CHANGED, handler);
  return () => window.removeEventListener(PIN_CHANGED, handler);
}

export interface WorkRail {
  /** A work surface is on screen at a width that has the rail (so the work-surface rail rules apply). */
  active: boolean;
  /** The person's pin, which only counts while `active`. */
  pinned: boolean;
  /** Pinned open on a work surface: the rail is expanded and pushes, as it does elsewhere. */
  pinnedOpen: boolean;
  /** The full menu is showing over the content. */
  over: boolean;
  /** The menu was opened by its button (move focus into it) rather than by the pointer. */
  byButton: boolean;
  /** Pointer in or out of the rail or the open menu (debounced). */
  hover(on: boolean): void;
  /** The top bar button: unpin when pinned, else open or close the menu over the content. */
  toggle(): void;
  setPinned(on: boolean): void;
  close(): void;
}

export function useWorkRail({
  active,
  userId,
}: {
  active: boolean;
  /** The signed-in person: the pin is remembered per person. */
  userId: string | null;
}): WorkRail {
  const key = `${PIN_KEY}.${userId ?? "anonymous"}`;
  const [pinned, setPinnedState] = useState(() =>
    typeof window === "undefined" ? false : readPinned(key),
  );
  const [over, setOver] = useState(false);
  const [byButton, setByButton] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => clear, [clear]);
  // A different person on this browser: read their pin. (Set while rendering, from the change itself,
  // so the screen never draws the previous person's pin first.)
  const [pinKey, setPinKey] = useState(key);
  if (pinKey !== key) {
    setPinKey(key);
    setPinnedState(readPinned(key));
  }
  // Tell a page that keeps the pin elsewhere (and hear its request to set it).
  useEffect(() => {
    lastPinned = pinned;
    window.dispatchEvent(new CustomEvent<boolean>(PIN_CHANGED, { detail: pinned }));
  }, [pinned]);
  // Leaving the work surface, or going to another page from the menu, closes it.
  const { pathname } = useLocation();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOver(false);
    setByButton(false);
  }
  // Leaving the work surface closes the menu (set from the change itself); a pending hover timer is
  // a side effect, so it is cleared in the effect.
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setOver(false);
      setByButton(false);
    }
  }
  useEffect(() => {
    if (!active) clear();
  }, [active, clear]);

  const hover = useCallback(
    (on: boolean) => {
      if (!active) return;
      clear();
      timer.current = setTimeout(
        () => {
          setOver(on);
          if (on) setByButton(false);
        },
        on ? HOVER_IN_MS : HOVER_OUT_MS,
      );
    },
    [active, clear],
  );
  const setPinned = useCallback(
    (on: boolean) => {
      setPinnedState(on);
      writePinned(key, on);
      if (on) setOver(false);
    },
    [key],
  );
  useEffect(() => {
    const onRequest = (e: Event) => setPinned((e as CustomEvent<boolean>).detail === true);
    window.addEventListener(PIN_REQUEST, onRequest);
    return () => window.removeEventListener(PIN_REQUEST, onRequest);
  }, [setPinned]);
  const toggle = useCallback(() => {
    clear();
    if (pinned) {
      setPinned(false);
      return;
    }
    setByButton(true);
    setOver((o) => !o);
  }, [pinned, setPinned, clear]);
  const close = useCallback(() => {
    clear();
    setOver(false);
  }, [clear]);
  return {
    active,
    pinned,
    pinnedOpen: active && pinned,
    over: active && over && !pinned,
    byButton,
    hover,
    toggle,
    setPinned,
    close,
  };
}

/**
 * The full menu over the content. It is the same navigation the expanded rail shows (`children`),
 * placed at the start edge over the rail, the top bar and the surface; Escape and a press outside
 * close it, and leaving it with the pointer closes it after a moment.
 */
export function WorkRailOverlay({
  rail,
  children,
}: {
  rail: Pick<WorkRail, "over" | "byButton" | "hover" | "close" | "setPinned">;
  children: ReactNode;
}) {
  const t = useT();
  const { over, byButton, hover, close, setPinned } = rail;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!over) return;
    if (byButton) ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      close();
      document.querySelector<HTMLElement>('[data-testid="sidebar-toggle"]')?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      // The top bar's own button decides for itself (it toggles).
      if (target?.closest('[data-testid="sidebar-toggle"]')) return;
      if (ref.current && target && !ref.current.contains(target)) close();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [over, byButton, close]);
  if (!over) return null;
  return (
    <nav
      ref={ref}
      aria-label={t("console.shell.consoleNavigation")}
      className={clsx(
        "fixed inset-y-0 start-0 z-40 flex w-72 max-w-[86vw] flex-col overflow-y-auto border-e border-separator bg-surface shadow-overlay outline-none",
      )}
      data-testid="work-rail-overlay"
      tabIndex={-1}
      onPointerEnter={() => hover(true)}
      onPointerLeave={() => hover(false)}
    >
      <div className="flex shrink-0 justify-end px-2 pt-2">
        <Button
          isIconOnly
          aria-label={t("console.shell.rail.pin")}
          size="sm"
          variant="ghost"
          onPress={() => setPinned(true)}
        >
          <Pin aria-hidden className="size-4" />
        </Button>
      </div>
      {children}
    </nav>
  );
}
