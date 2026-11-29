import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowUturnCcwLeft, ArrowUturnCwRight } from "@gravity-ui/icons";
import { Button, Chip, Tabs, Tooltip } from "@heroui/react";
import { Resizable } from "@heroui-pro/react/resizable";
import { clsx } from "clsx";
import { Sheet } from "@heroui-pro/react/sheet";
import { useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { OverlaySheet } from "@/components/dashboard/drawer";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { useT } from "@/components/i18n/i18n";

import { StudioLinkTabs } from "../studio-link-tabs";
import { useStudioEditorSheet } from "../studio-page";
import { V2_MODES, type V2Mode, type V2PanelTab } from "./studio-v2-model";

/*
 * Coach Studio v2 frame (plan §13, `studio.layout.v2`; the old `CoachStudioShell` stays for the
 * flag-off path) on the approved canvas (CoachStudioBoard): one header — title, the mode tabs
 * Board · Plan · Lineup · Replay (HeroUI Tabs as links), presence avatars (people and Academorix
 * AI), the save state, Undo / Redo, then Present, Share, Export, More and Save — then the grouped
 * tool rail on the start edge, the context bar over the board, the board, the session strip under
 * it, and the side panel with the tabs Inspector · Roster · AI · Comments, each with its count
 * where it has one. From 1024 px the board and the panel are a resizable split (remembered);
 * below, the board takes the room and the panel opens in a sheet from a bar of its tab names
 * (each with its count). Focus hides the panel. Every slot is optional, so the
 * set and sequence builders (no rail, no context bar) and the session plan use the same frame.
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
  /** Present (the board shown alone), before Share. */
  present?: ReactNode;
  share?: ReactNode;
  exportMenu?: ReactNode;
  /** More, Save and anything else at the end of the header. */
  actions?: ReactNode;
  rail?: ReactNode;
  contextBar?: ReactNode;
  /** Notices over the board (soft-lock, conflicts). */
  notices?: ReactNode;
  children: ReactNode;
  sessionStrip?: ReactNode;
  panel: Partial<Record<V2PanelTab, ReactNode>>;
  /** A count after a panel tab's name ("Comments 2"); none or 0 shows no count. */
  panelCounts?: Partial<Record<V2PanelTab, number>>;
  panelTab: V2PanelTab;
  onPanelTab(tab: V2PanelTab): void;
  /** Focus: the side panel is hidden and the board takes the room. */
  focus?: boolean;
}

const TAB_LABEL: Readonly<Record<V2PanelTab, AcademorixMessageKey>> = {
  inspector: "console.studio.v2.panel.inspector",
  roster: "console.studio.v2.panel.roster",
  ai: "console.studio.v2.panel.ai",
  comments: "console.studio.v2.panel.comments",
};

/** The mode tabs: HeroUI Tabs, each one a link to its screen (ui.md "Tabs or segments"). */
export function StudioModeTabs({
  activeMode,
  modeLinks,
}: {
  activeMode: V2Mode;
  modeLinks: Partial<Record<V2Mode, string>>;
}) {
  const t = useT();
  const { pathname, search } = useLocation();
  const modes = V2_MODES.filter((m) => m === activeMode || modeLinks[m]);
  return (
    <div data-slot="studio-modes">
      <StudioLinkTabs<V2Mode>
        ariaLabel={t("console.studio.v2.modes.label")}
        current={activeMode}
        tabs={modes.map((m) => ({
          id: m,
          label: t(`console.studio.v2.modes.${m}`),
          // The current mode links to where it is (it is marked, never a jump).
          href: m === activeMode ? `${pathname}${search}` : (modeLinks[m] ?? pathname),
        }))}
      />
    </div>
  );
}

export function StudioShellV2({
  title,
  activeMode,
  modeLinks,
  status,
  avatars,
  undo,
  present,
  share,
  exportMenu,
  actions,
  rail,
  contextBar,
  notices,
  children,
  sessionStrip,
  panel,
  panelCounts,
  panelTab,
  onPanelTab,
  focus = false,
}: StudioShellV2Props) {
  const t = useT();
  // Inside the focus modal the hub page keeps its own chrome; as a page the editor is a canvas.
  const inSheet = useStudioEditorSheet() !== null;
  useShellChrome(inSheet ? "page" : "canvas", false);
  const wide = useMediaQuery("(min-width: 1024px)");
  const [sheetOpen, setSheetOpen] = useState(false);
  const tabs = focus
    ? []
    : (Object.keys(TAB_LABEL) as V2PanelTab[]).filter((k) => panel[k] !== undefined);
  const current = tabs.includes(panelTab) ? panelTab : (tabs[0] ?? "inspector");

  const viewport = (
    <div className="flex min-h-[28rem] min-w-0 flex-1 overflow-hidden lg:h-full">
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
  );

  const aside = tabs.length ? (
    <aside
      aria-label={t("console.studio.board.panels")}
      className={clsx("w-full shrink-0 overflow-y-auto bg-surface", wide && "h-full")}
      data-slot="studio-panel"
    >
      <Tabs selectedKey={current} onSelectionChange={(k) => onPanelTab(k as V2PanelTab)}>
        <Tabs.List aria-label={t("console.studio.shell.panelTabs")}>
          {tabs.map((k) => {
            const count = panelCounts?.[k] ?? 0;
            return (
              <Tabs.Tab key={k} id={k}>
                {t(TAB_LABEL[k])}
                {count > 0 ? (
                  <Chip className="ms-1.5" size="sm" variant="soft">
                    <Chip.Label className="tabular-nums">{count}</Chip.Label>
                  </Chip>
                ) : null}
              </Tabs.Tab>
            );
          })}
        </Tabs.List>
        {tabs.map((k) => (
          <Tabs.Panel key={k} className="p-3" id={k}>
            {panel[k]}
          </Tabs.Panel>
        ))}
      </Tabs>
    </aside>
  ) : null;

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden"
      data-page-layout="canvas"
      data-studio-focus={focus ? "on" : undefined}
      data-studio-layout="v2"
    >
      <header
        className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-separator px-3 py-1.5 sm:px-4"
        data-slot="studio-header"
      >
        <div className="min-w-0 flex-1">{title}</div>
        <StudioModeTabs activeMode={activeMode} modeLinks={modeLinks} />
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
        {present}
        {share}
        {exportMenu}
        {actions}
      </header>

      {!wide && aside ? (
        <OverlaySheet
          ariaLabel={t("console.studio.board.panels")}
          isOpen={sheetOpen}
          placement="bottom"
          size="lg"
          onOpenChange={setSheetOpen}
        >
          <Sheet.Body className="min-h-0 flex-1 overflow-y-auto p-0" data-slot="studio-panel-sheet">
            {aside}
          </Sheet.Body>
        </OverlaySheet>
      ) : null}
      {wide && aside ? (
        <div className="min-h-0 flex-1" data-slot="studio-body">
          <Resizable autoSaveId="academorix.studio.panel" orientation="horizontal">
            <Resizable.Panel id="studio-board" minSize={40}>
              {viewport}
            </Resizable.Panel>
            <Resizable.Handle withIndicator type="line" variant="secondary" />
            <Resizable.Panel
              defaultSize="320px"
              groupResizeBehavior="preserve-pixel-size"
              id="studio-panel"
              maxSize="520px"
              minSize="280px"
            >
              {aside}
            </Resizable.Panel>
          </Resizable>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto" data-slot="studio-body">
          {viewport}
          {tabs.length ? (
            <div
              aria-label={t("console.studio.board.panels")}
              className="flex shrink-0 gap-1 overflow-x-auto border-t border-separator bg-surface px-2 py-1.5"
              data-slot="studio-panel-bar"
              role="group"
            >
              {tabs.map((k) => {
                const count = panelCounts?.[k] ?? 0;
                return (
                  <Button
                    key={k}
                    aria-haspopup="dialog"
                    size="sm"
                    variant={sheetOpen && current === k ? "secondary" : "ghost"}
                    onPress={() => {
                      onPanelTab(k);
                      setSheetOpen(true);
                    }}
                  >
                    {t(TAB_LABEL[k])}
                    {count > 0 ? (
                      <Chip size="sm" variant="soft">
                        <Chip.Label className="tabular-nums">{count}</Chip.Label>
                      </Chip>
                    ) : null}
                  </Button>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
