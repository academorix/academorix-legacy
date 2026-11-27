import { createPortal } from "react-dom";
import {
  createContext,
  useContext,
  useId,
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
 *   page      — legacy frame: centred column, at most 1600px, with padding (unmigrated pages)
 *   document  — same frame; PageShell narrows its own column to ≤720px
 *   list      — same frame (max 1600px) so tables breathe
 *   canvas    — no frame: full-bleed, exactly the viewport height under the top bar
 *
 * The top bar is never capped: it spans the whole width beside the rail while the framed
 * content under it stops at 1600px (`max-w-content`, THEME-W, ACA-1011).
 */
export type ShellChrome = "page" | "document" | "list" | "canvas";

interface ShellLayoutValue {
  chrome: ShellChrome;
  setChrome(chrome: ShellChrome): void;
  /** The primary sidebar is collapsed to its icon rail by a page's Focus toggle. */
  focus: boolean;
  setFocus(focus: boolean): void;
  /** The right contextual sidebar: a page registers a title (see `ContextSidebar`). */
  asideTitle: string | null;
  setAsideTitle(title: string | null): void;
  /** The element the open sidebar renders into (null while closed). */
  asideEl: HTMLElement | null;
  setAsideEl(el: HTMLElement | null): void;
  /** The page header's slot for page actions a table contributes (Export CSV); null without one. */
  pageActionsEl: HTMLElement | null;
  setPageActionsEl(el: HTMLElement | null): void;
  /** The table that owns the header's Export (the first mounted one; the rest export inline). */
  exportOwner: string | null;
  setExportOwner(update: (owner: string | null) => string | null): void;
  /**
   * The page is a work surface (rule W1 to W12): canvas chrome with the rail folded to icons, no
   * page header, the place and views in the top bar (see `useWorkSurface`, `useTopBarSlots`).
   */
  workSurface: boolean;
  setWorkSurface(on: boolean): void;
  /** The top bar's slot after the breadcrumb area, where a page's declared breadcrumb renders. */
  breadcrumbEl: HTMLElement | null;
  setBreadcrumbEl(el: HTMLElement | null): void;
  /** The top bar's slot after the breadcrumb, where a page's views render (one segmented control). */
  viewsEl: HTMLElement | null;
  setViewsEl(el: HTMLElement | null): void;
  /** True while a mounted page declares its own breadcrumb (it replaces the path-derived one). */
  breadcrumbDeclared: boolean;
  setBreadcrumbDeclared(on: boolean): void;
}

const ShellLayoutContext = createContext<ShellLayoutValue | null>(null);

/** Owned by ConsoleShell. */
export function useShellLayoutState() {
  const [chrome, setChrome] = useState<ShellChrome>("page");
  const [focus, setFocus] = useState(false);
  const [asideTitle, setAsideTitle] = useState<string | null>(null);
  const [asideEl, setAsideEl] = useState<HTMLElement | null>(null);
  const [pageActionsEl, setPageActionsEl] = useState<HTMLElement | null>(null);
  const [exportOwner, setExportOwner] = useState<string | null>(null);
  const [workSurface, setWorkSurface] = useState(false);
  const [breadcrumbEl, setBreadcrumbEl] = useState<HTMLElement | null>(null);
  const [viewsEl, setViewsEl] = useState<HTMLElement | null>(null);
  const [breadcrumbDeclared, setBreadcrumbDeclared] = useState(false);
  const value = useMemo<ShellLayoutValue>(
    () => ({
      chrome,
      setChrome,
      focus,
      setFocus,
      asideTitle,
      setAsideTitle,
      asideEl,
      setAsideEl,
      pageActionsEl,
      setPageActionsEl,
      exportOwner,
      setExportOwner,
      workSurface,
      setWorkSurface,
      breadcrumbEl,
      setBreadcrumbEl,
      viewsEl,
      setViewsEl,
      breadcrumbDeclared,
      setBreadcrumbDeclared,
    }),
    [
      chrome,
      focus,
      asideTitle,
      asideEl,
      pageActionsEl,
      exportOwner,
      workSurface,
      breadcrumbEl,
      viewsEl,
      breadcrumbDeclared,
    ],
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

/**
 * Declare this page a work surface (a map, a plan, a canvas editor, a wall) for as long as it is
 * mounted: the canvas chrome (no frame, no page padding), the rail folded to icons by itself (hover
 * or its button opens it over the content; a pin is remembered for work surfaces only) and no page
 * header. Everything resets when the page unmounts, so the person's own rail state comes back.
 * Put the place and the views in the top bar with `useTopBarSlots`.
 */
export function useWorkSurface() {
  useShellChrome("canvas", true);
  const setWorkSurface = useShellLayout()?.setWorkSurface;
  useLayoutEffect(() => {
    setWorkSurface?.(true);
    return () => setWorkSurface?.(false);
  }, [setWorkSurface]);
}

/**
 * The shell's right-side contextual sidebar (spec 056 §2). A page renders its contextual
 * content as children; the header then shows a toggle and the content appears in a drawer on
 * the inline end (a bottom sheet on phones). Unmounting the page removes the toggle.
 */
export function ContextSidebar({ title, children }: { title: string; children: ReactNode }) {
  const shell = useShellLayout();
  const setTitle = shell?.setAsideTitle;
  useLayoutEffect(() => {
    setTitle?.(title);
    return () => setTitle?.(null);
  }, [title, setTitle]);
  return shell?.asideEl ? createPortal(children, shell.asideEl) : null;
}

/** Where a page header offers its table-contributed actions: render once inside the header's actions. */
export function PageActionsSlot() {
  const setEl = useShellLayout()?.setPageActionsEl;
  return <span ref={setEl} className="contents" data-slot="page-actions" />;
}

/**
 * Render `node` (a table's Export) in the page header's actions when the page has a header slot
 * and this is the page's first table; otherwise where it stands.
 */
export function PageAction({ children }: { children: ReactNode }) {
  const shell = useShellLayout();
  const id = useId();
  const setOwner = shell?.setExportOwner;
  useLayoutEffect(() => {
    setOwner?.((o) => o ?? id);
    return () => setOwner?.((o) => (o === id ? null : o));
  }, [id, setOwner]);
  return shell?.pageActionsEl && shell.exportOwner === id
    ? createPortal(children, shell.pageActionsEl)
    : children;
}
