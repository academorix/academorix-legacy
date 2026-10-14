/**
 * CoachStudioShell — the reusable studio frame (spec 056 §23).
 *
 * Modes: Normal · Focus · Presentation.
 * - Normal: all chrome visible, sidebar expanded
 * - Focus: sidebar collapsed, panel and status bar hidden
 * - Presentation: minimal chrome, fullscreen
 *
 * Persistence is per user per browser (localStorage, keyed by user id).
 * Nothing uses it yet — briefs 06 and 07 adopt it.
 */
import { useT } from "@/lib/i18n";
import { useConsoleSession } from "@/lib/console-session";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { Button, Kbd, Tabs, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { modeLayout, readStudioMode, writeStudioMode, type StudioMode } from "./studio-modes";

const WIDE = "(min-width: 900px)";

/**
 * Hooks the studio mode to localStorage and the user's session.
 */
export function useStudioMode(): [StudioMode, (m: StudioMode) => void] {
  const session = useConsoleSession();
  const userId = session.me?.user.id ?? null;
  const [mode, setMode] = useState<StudioMode>(() =>
    typeof window === "undefined" ? "normal" : readStudioMode(userId),
  );

  const setCurrentMode = useCallback(
    (m: StudioMode) => {
      setMode(m);
      writeStudioMode(userId, m);
    },
    [userId],
  );

  return [mode, setCurrentMode];
}

export interface CoachStudioShellProps {
  /** Back link + editable title; the caller brings its own heading. */
  title: ReactNode;
  /** Save / live chip. */
  status?: ReactNode;
  /** Share, export, save. */
  headerActions?: ReactNode;
  /** Studio toolbar. */
  toolbar?: ReactNode;
  /** The viewport (board canvas, lineup, plan). */
  children: ReactNode;
  /** Properties panel content (selected element properties). */
  propertiesPanel?: ReactNode;
  /** Layers panel content (element list). */
  layersPanel?: ReactNode;
  /** Board settings panel content. */
  boardPanel?: ReactNode;
  /** Comments slot. */
  comments?: ReactNode;
  /** Inspector panel content (read-only element view). */
  inspectorPanel?: ReactNode;
  /** Accessible name for the right panel. */
  panelLabel: string;
  /** Floating playback controls bottom-centre in Presentation. */
  presentationBar?: ReactNode;
  /** Status bar data (zoom, selection, collaborators). */
  statusBar?: {
    zoomPercent?: number;
    selectionCount: number;
    collaborators: readonly {
      key: string;
      name: string;
      colour: string;
    }[];
  };
  /** Current studio mode. */
  mode: StudioMode;
  /** Change the studio mode. */
  onModeChange(m: StudioMode): void;
  /** Whether the body scrolls (lineups, plans) or the viewport fills the remaining height (board). */
  bodyScroll?: boolean;
}

export function CoachStudioShell({
  title,
  status,
  headerActions,
  toolbar,
  children,
  propertiesPanel,
  layersPanel,
  boardPanel,
  comments,
  inspectorPanel,
  panelLabel,
  presentationBar,
  statusBar,
  mode,
  onModeChange,
  bodyScroll = false,
}: CoachStudioShellProps) {
  const t = useT();
  const wide = useMediaQuery(WIDE);
  const layout = modeLayout(mode);
  const rootRef = useRef<HTMLDivElement>(null);

  // Sidebar collapse contract (shell-layout.tsx)
  useShellChrome("canvas", layout.collapseSidebar && wide);

  // Fullscreen management for Presentation mode
  useEffect(() => {
    if (mode !== "presentation") return;

    const el = rootRef.current;
    if (!el) return;

    // Request fullscreen (ignore rejection)
    el.requestFullscreen?.()?.catch(() => undefined);

    const onChange = () => {
      if (!document.fullscreenElement && mode === "presentation") {
        onModeChange("normal");
      }
    };

    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, [mode, onModeChange]);

  // Exit fullscreen when leaving Presentation mode
  useEffect(() => {
    if (mode !== "presentation" && document.fullscreenElement) {
      document.exitFullscreen?.()?.catch(() => undefined);
    }
  }, [mode]);

  // Escape key to exit Presentation
  useEffect(() => {
    if (mode !== "presentation") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onModeChange("normal");
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mode, onModeChange]);

  // F / P shortcuts (Normal and Focus only)
  useEffect(() => {
    if (mode === "presentation") return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Ignore while typing in an input, textarea, select or contenteditable
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      // Ignore when a modifier key is held
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Shift+P, because plain P is the board editor's player tool.
      if (!e.shiftKey && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        onModeChange(mode === "focus" ? "normal" : "focus");
      } else if (e.shiftKey && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        onModeChange("presentation");
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mode, onModeChange]);

  const [activeTab, setActiveTab] = useState<
    "props" | "layers" | "board" | "comments" | "inspector"
  >("props");

  return (
    <div
      ref={rootRef}
      className={clsx("flex h-full min-h-0 flex-col", !bodyScroll && "overflow-hidden")}
      data-page-layout="canvas"
      data-studio-mode={mode}
    >
      {/* Header row */}
      {layout.header ? (
        <header
          className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-separator px-3 py-1.5 sm:px-4"
          data-slot="studio-header"
        >
          <div className="min-w-0 flex-1">{title}</div>
          {status ? <div className="flex items-center">{status}</div> : null}
          <div
            className="flex items-center gap-1.5"
            role="group"
            aria-label={t("console.studio.shell.mode")}
          >
            <Tooltip delay={400}>
              <Button
                aria-label={t("console.studio.shell.mode.normal")}
                aria-keyshortcuts="f"
                aria-pressed={mode === "normal"}
                size="sm"
                variant={mode === "normal" ? "secondary" : "ghost"}
                onPress={() => onModeChange("normal")}
              >
                {t("console.studio.shell.mode.normal")}
              </Button>
              <Tooltip.Content>
                <span className="flex items-center gap-1">
                  {t("console.studio.shell.mode.normal")} <Kbd>F</Kbd>
                </span>
              </Tooltip.Content>
            </Tooltip>
            <Tooltip delay={400}>
              <Button
                aria-label={t("console.studio.shell.mode.focus")}
                aria-keyshortcuts="f"
                aria-pressed={mode === "focus"}
                size="sm"
                variant={mode === "focus" ? "secondary" : "ghost"}
                onPress={() => onModeChange("focus")}
              >
                {t("console.studio.shell.mode.focus")}
              </Button>
              <Tooltip.Content>
                <span className="flex items-center gap-1">
                  {t("console.studio.shell.mode.focus")} <Kbd>F</Kbd>
                </span>
              </Tooltip.Content>
            </Tooltip>
            <Tooltip delay={400}>
              <Button
                aria-label={t("console.studio.shell.mode.presentation")}
                aria-keyshortcuts="Shift+P"
                aria-pressed={mode === "presentation"}
                size="sm"
                variant={mode === "presentation" ? "secondary" : "ghost"}
                onPress={() => onModeChange("presentation")}
              >
                {t("console.studio.shell.mode.presentation")}
              </Button>
              <Tooltip.Content>
                <span className="flex items-center gap-1">
                  {t("console.studio.shell.mode.presentation")}{" "}
                  <Kbd>
                    <Kbd.Abbr keyValue="shift" />P
                  </Kbd>
                </span>
              </Tooltip.Content>
            </Tooltip>
          </div>
          {headerActions ? <div className="flex items-center gap-1.5">{headerActions}</div> : null}
        </header>
      ) : null}

      {/* Toolbar row */}
      {layout.toolbar && toolbar ? (
        <div
          className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-separator bg-surface px-3 py-1.5"
          data-slot="studio-toolbar"
        >
          {toolbar}
        </div>
      ) : null}

      {/* Body */}
      <div
        className={clsx("flex min-h-0 flex-1", !bodyScroll && "overflow-hidden")}
        data-slot="studio-body"
      >
        {/* Viewport */}
        <div
          className={clsx("min-w-0 flex-1", !bodyScroll && "overflow-auto")}
          data-slot="studio-viewport"
        >
          {children}
        </div>

        {/* Right panel */}
        {layout.panel &&
        (propertiesPanel || layersPanel || boardPanel || comments || inspectorPanel) ? (
          <aside
            aria-label={panelLabel}
            className="w-72 shrink-0 border-s border-separator overflow-y-auto bg-surface"
            data-slot="studio-panel"
          >
            <Tabs
              selectedKey={activeTab}
              onSelectionChange={(k) => setActiveTab(k as typeof activeTab)}
            >
              <Tabs.List aria-label={t("console.studio.shell.panelTabs")}>
                {propertiesPanel ? (
                  <Tabs.Tab id="props">{t("console.studio.shell.tab.props")}</Tabs.Tab>
                ) : null}
                {layersPanel ? (
                  <Tabs.Tab id="layers">{t("console.studio.shell.tab.layers")}</Tabs.Tab>
                ) : null}
                {boardPanel ? (
                  <Tabs.Tab id="board">{t("console.studio.shell.tab.board")}</Tabs.Tab>
                ) : null}
                {comments ? (
                  <Tabs.Tab id="comments">{t("console.studio.shell.tab.comments")}</Tabs.Tab>
                ) : null}
                {inspectorPanel ? (
                  <Tabs.Tab id="inspector">{t("console.studio.shell.tab.inspector")}</Tabs.Tab>
                ) : null}
              </Tabs.List>
              {propertiesPanel ? <Tabs.Panel id="props">{propertiesPanel}</Tabs.Panel> : null}
              {layersPanel ? <Tabs.Panel id="layers">{layersPanel}</Tabs.Panel> : null}
              {boardPanel ? <Tabs.Panel id="board">{boardPanel}</Tabs.Panel> : null}
              {comments ? <Tabs.Panel id="comments">{comments}</Tabs.Panel> : null}
              {inspectorPanel ? <Tabs.Panel id="inspector">{inspectorPanel}</Tabs.Panel> : null}
            </Tabs>
          </aside>
        ) : null}
      </div>

      {/* Status bar */}
      {layout.statusBar && statusBar ? (
        <div
          className="flex shrink-0 items-center gap-x-3 gap-y-1.5 border-t border-separator bg-surface px-3 py-1.5 text-xs text-muted"
          role="status"
          data-slot="studio-status-bar"
        >
          {typeof statusBar.zoomPercent === "number" ? (
            <span>
              {t("console.studio.shell.zoom", {
                n: Math.round(statusBar.zoomPercent),
              })}
            </span>
          ) : null}
          <span>
            {t("console.studio.shell.selection", {
              count: statusBar.selectionCount,
            })}
          </span>
          {statusBar.collaborators.length > 0 ? (
            <div className="flex items-center gap-1">
              {statusBar.collaborators.slice(0, 5).map((c) => (
                <div
                  key={c.key}
                  className="size-5 rounded-full"
                  style={{ backgroundColor: c.colour }}
                  title={c.name}
                >
                  <span className="sr-only">{c.name}</span>
                </div>
              ))}
              {statusBar.collaborators.length > 5 ? (
                <span className="type-data">+{statusBar.collaborators.length - 5}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Presentation mode: exit button + floating playback controls */}
      {mode === "presentation" ? (
        <>
          <Button
            className="fixed end-4 top-4 z-50"
            size="sm"
            variant="secondary"
            onPress={() => onModeChange("normal")}
          >
            {t("console.studio.shell.exitPresentation")}
          </Button>
          {presentationBar ? (
            <div className="fixed bottom-8 inset-x-0 z-50 mx-auto w-fit">{presentationBar}</div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
