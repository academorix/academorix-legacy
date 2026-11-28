import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowUturnCcwLeft, ArrowUturnCwRight } from "@gravity-ui/icons";
import { Button, Tabs, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { useT } from "@/lib/i18n";

import { useStudioEditorSheet } from "../studio-page";

import { V2_MODES, type V2Mode, type V2PanelTab } from "./studio-v2-model";

/*
 * Coach Studio v2 frame (plan §13, `studio.layout.v2`; the old `CoachStudioShell` stays for the
 * flag-off path). One header — title, the mode tabs Board · Plan · Lineup · Replay, presence
 * avatars (people and Academorix AI), Undo / Redo, Share, Export — then the grouped tool rail on
 * the start edge, the context bar over the board, the board, the session strip under it, and the
 * side panel with the tabs Inspector · Roster · AI · Comments. Every slot is optional, so the
 * set and sequence builders (no rail, no context bar) use the same frame.
 */
export interface StudioShellV2Props {
  title: ReactNode;
  /** Which mode tab is current; the others are links to their screens. */
  activeMode: V2Mode;
  /** Where each mode tab goes (omit one to hide it). */
  modeLinks: Partial<Record<V2Mode, string>>;
  status?: ReactNode;
  /** People + AI avatars (the caller renders both). */
  avatars?: ReactNode;
  undo?: { canUndo: boolean; canRedo: boolean; onUndo(): void; onRedo(): void } | null;
  share?: ReactNode;
  exportMenu?: ReactNode;
  /** Save and anything else at the end of the header. */
  actions?: ReactNode;
  rail?: ReactNode;
  contextBar?: ReactNode;
  /** Notices over the board (soft-lock, conflicts). */
  notices?: ReactNode;
  children: ReactNode;
  sessionStrip?: ReactNode;
  panel: Partial<Record<V2PanelTab, ReactNode>>;
  panelTab: V2PanelTab;
  onPanelTab(tab: V2PanelTab): void;
}

const TAB_LABEL: Readonly<Record<V2PanelTab, AcademorixMessageKey>> = {
  inspector: "console.studio.v2.panel.inspector",
  roster: "console.studio.v2.panel.roster",
  ai: "console.studio.v2.panel.ai",
  comments: "console.studio.v2.panel.comments",
};

export function StudioShellV2({
  title,
  activeMode,
  modeLinks,
  status,
  avatars,
  undo,
  share,
  exportMenu,
  actions,
  rail,
  contextBar,
  notices,
  children,
  sessionStrip,
  panel,
  panelTab,
  onPanelTab,
}: StudioShellV2Props) {
  const t = useT();
  // Inside the focus modal the hub page keeps its own chrome; as a page the editor is a canvas.
  const inSheet = useStudioEditorSheet() !== null;
  useShellChrome(inSheet ? "page" : "canvas", false);
  const tabs = (Object.keys(TAB_LABEL) as V2PanelTab[]).filter((k) => panel[k] !== undefined);
  const current = tabs.includes(panelTab) ? panelTab : (tabs[0] ?? "inspector");

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden"
      data-page-layout="canvas"
      data-studio-layout="v2"
    >
      <header
        className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-separator px-3 py-1.5 sm:px-4"
        data-slot="studio-header"
      >
        <div className="min-w-0 flex-1">{title}</div>
        <nav aria-label={t("console.studio.v2.modes.label")} data-slot="studio-modes">
          <ul className="flex items-center gap-0.5 rounded-full bg-surface-secondary p-0.5">
            {V2_MODES.filter((m) => m === activeMode || modeLinks[m]).map((m) => {
              const on = m === activeMode;
              const label = t(`console.studio.v2.modes.${m}`);
              return (
                <li key={m}>
                  {on ? (
                    <span
                      aria-current="page"
                      className="inline-flex rounded-full bg-surface px-3 py-1 type-small font-semibold shadow-sm"
                    >
                      {label}
                    </span>
                  ) : (
                    <Link
                      className="inline-flex rounded-full px-3 py-1 type-small text-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      to={modeLinks[m]!}
                    >
                      {label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
        {avatars ? <div className="flex items-center gap-2">{avatars}</div> : null}
        {status ? <div className="flex items-center">{status}</div> : null}
        {undo ? (
          <div
            aria-label={t("console.studio.v2.history")}
            className="flex items-center"
            role="group"
          >
            <Tooltip delay={300}>
              <Button
                isIconOnly
                aria-keyshortcuts="Control+Z Meta+Z"
                aria-label={t("console.studio.board.undo")}
                isDisabled={!undo.canUndo}
                size="sm"
                variant="ghost"
                onPress={undo.onUndo}
              >
                <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
              <Tooltip.Content>{t("console.studio.board.undo")}</Tooltip.Content>
            </Tooltip>
            <Tooltip delay={300}>
              <Button
                isIconOnly
                aria-keyshortcuts="Control+Y Meta+Shift+Z"
                aria-label={t("console.studio.board.redo")}
                isDisabled={!undo.canRedo}
                size="sm"
                variant="ghost"
                onPress={undo.onRedo}
              >
                <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
              <Tooltip.Content>{t("console.studio.board.redo")}</Tooltip.Content>
            </Tooltip>
          </div>
        ) : null}
        {share}
        {exportMenu}
        {actions}
      </header>

      <div
        className="flex min-h-0 flex-1 flex-col overflow-auto lg:flex-row lg:overflow-hidden"
        data-slot="studio-body"
      >
        <div className="flex min-h-[28rem] min-w-0 flex-1 overflow-hidden">
          {rail}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden" data-slot="studio-viewport">
            {contextBar}
            <div className={clsx("min-h-0 flex-1 overflow-auto", sessionStrip ? "" : "pb-2")}>
              {notices}
              {children}
            </div>
            {sessionStrip ? (
              <div
                className="shrink-0 border-t border-separator bg-surface"
                data-slot="studio-session-strip"
              >
                {sessionStrip}
              </div>
            ) : null}
          </div>
        </div>
        {tabs.length ? (
          <aside
            aria-label={t("console.studio.board.panels")}
            className="w-full shrink-0 overflow-y-auto border-t border-separator bg-surface lg:w-80 lg:border-s lg:border-t-0"
            data-slot="studio-panel"
          >
            <Tabs selectedKey={current} onSelectionChange={(k) => onPanelTab(k as V2PanelTab)}>
              <Tabs.List aria-label={t("console.studio.shell.panelTabs")}>
                {tabs.map((k) => (
                  <Tabs.Tab key={k} id={k}>
                    {t(TAB_LABEL[k])}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
              {tabs.map((k) => (
                <Tabs.Panel key={k} className="p-3" id={k}>
                  {panel[k]}
                </Tabs.Panel>
              ))}
            </Tabs>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
