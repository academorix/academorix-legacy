import { ChevronLeft, ChevronRight, CircleQuestion, Pulse } from "@gravity-ui/icons";
import { Breadcrumbs, Button, Tooltip } from "@heroui/react";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { PHONE_QUERY } from "@/components/dashboard/drawer/drawer-model";
import { NAV, currentNavItem, groupOf, navItemById } from "@/components/dashboard/nav";
import { HelpButton } from "@/components/help/help-panel";
import { useCanOpen } from "@/lib/access";
import { useLabel, useT } from "@/lib/i18n";
import type { SupportChatNotice } from "@/lib/support-chat";

import { ActivityBadge, useActivityBadge } from "../activity";
import { AiMark } from "../ai-mark";
import { GuideAnchor } from "../guide-anchor";
import { ShortcutKbd } from "../command-center/shortcut-kbd";
import type { CommandShortcut } from "../command-center/registry";
import { useShortcuts } from "../command-center/use-shortcuts";

import {
  backEntry,
  canBack,
  canForward,
  emptyTrack,
  forwardEntry,
  splitEntry,
  visit,
  type HistoryTrack,
} from "./history-model";
import { useCurrentPageCrumb } from "./page-crumb";
import { useConsoleLayout } from "./rail/layout-data";
import { topbarPlaces } from "./rail/layout-model";
import { usePanelRegistered, usePanelSlot } from "./panel-slot";
import type { PanelId } from "./panel-model";
import {
  WorkSurfaceCrumbs,
  WorkSurfaceToolsSlot,
  WorkSurfaceViews,
  useWorkSurfaceRegistration,
} from "./work-surface";

/*
 * The glass of the "three places" (ui.md 5e): the sticky top bar. Set here once. A translucent
 * page colour with a blur; solid under reduced transparency, more contrast, or no backdrop-filter.
 * No shared glass utility exists in the theme yet, so the utilities live in this one part.
 */
const GLASS =
  "bg-background/90 backdrop-blur " +
  "contrast-more:bg-background contrast-more:backdrop-blur-none " +
  "supports-[not(backdrop-filter:blur(1px))]:bg-background " +
  "[@media(prefers-reduced-transparency:reduce)]:bg-background " +
  "[@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none";

const BACK_KEYS: CommandShortcut = { mod: true, key: "[" };
const FORWARD_KEYS: CommandShortcut = { mod: true, key: "]" };

/** react-router keeps the position in `history.state.idx`. */
const historyIndex = (): number => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" ? idx : 0;
};

/** The page title for a stored history entry, or null when unknown. */
function useTitleOf() {
  const label = useLabel();
  return useCallback(
    (entry: string | null): string | null => {
      if (!entry) return null;
      const { pathname, search } = splitEntry(entry);
      const item = currentNavItem(pathname, search);
      if (item) return label("nav.item", item.id, item.label);
      return pathname === "/settings" || pathname.startsWith("/settings/")
        ? label("nav.item", "settings", "Settings")
        : null;
    },
    [label],
  );
}

function TipButton({
  tip,
  keys,
  children,
  ...props
}: {
  tip: string;
  keys?: CommandShortcut;
  children: ReactNode;
} & Omit<Parameters<typeof Button>[0], "children">) {
  return (
    <Tooltip>
      <Tooltip.Trigger>
        <Button
          isIconOnly
          className="size-11 shrink-0 sm:size-9"
          size="sm"
          variant="ghost"
          {...props}
        >
          {children}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">
        <span className="flex items-center gap-2">
          {tip}
          {keys ? <ShortcutKbd shortcut={keys} /> : null}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}

/** Back and Forward: react-router history, off when there is no step. */
function HistoryButtons() {
  const t = useT();
  const navigate = useNavigate();
  const { key, pathname, search } = useLocation();
  const action = useNavigationType();
  const titleOf = useTitleOf();
  const [track, setTrack] = useState<HistoryTrack>(emptyTrack);
  useEffect(() => {
    setTrack((cur) => visit(cur, { idx: historyIndex(), entry: pathname + search, action }));
    // One record per location change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const back = canBack(track);
  const forward = canForward(track);
  const backTitle = titleOf(backEntry(track));
  const forwardTitle = titleOf(forwardEntry(track));
  const backLabel = backTitle
    ? t("console.shell.backTo", { page: backTitle })
    : t("console.shell.back");
  const forwardLabel = forwardTitle
    ? t("console.shell.forwardTo", { page: forwardTitle })
    : t("console.shell.forward");
  const goBack = () => {
    if (back) void navigate(-1);
  };
  const goForward = () => {
    if (forward) void navigate(1);
  };
  useShortcuts([
    { id: "historyBack", shortcut: BACK_KEYS, run: goBack },
    { id: "historyForward", shortcut: FORWARD_KEYS, run: goForward },
  ]);
  return (
    <div className="hidden items-center gap-0.5 sm:flex" data-testid="history-buttons">
      <TipButton
        aria-keyshortcuts="Meta+[ Control+["
        aria-label={backLabel}
        data-testid="history-back"
        isDisabled={!back}
        keys={BACK_KEYS}
        tip={backLabel}
        onPress={goBack}
      >
        <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </TipButton>
      <TipButton
        aria-keyshortcuts="Meta+] Control+]"
        aria-label={forwardLabel}
        data-testid="history-forward"
        isDisabled={!forward}
        keys={FORWARD_KEYS}
        tip={forwardLabel}
        onPress={goForward}
      >
        <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </TipButton>
    </div>
  );
}

/** Section › page › record, from the nav registry (1024 px and up); below, the title alone. */
function Trail({ grow = true }: { grow?: boolean }) {
  const t = useT();
  const label = useLabel();
  const lg = useMediaQuery("(min-width: 1024px)");
  const { pathname, search } = useLocation();
  const record = useCurrentPageCrumb();
  const item = currentNavItem(pathname, search);
  const inSettings = !item && (pathname === "/settings" || pathname.startsWith("/settings/"));
  const page = item
    ? label("nav.item", item.id, item.label)
    : inSettings
      ? label("nav.item", "settings", "Settings")
      : "";
  if (!lg) {
    return (
      <p
        className="min-w-0 flex-1 truncate ps-1.5 type-small font-semibold"
        data-testid="header-title"
      >
        {record ?? page}
      </p>
    );
  }
  const gid = item ? groupOf(item.id) : null;
  const group = NAV.find((e) => e.kind === "group" && e.id === gid);
  return (
    <Breadcrumbs
      aria-label={t("console.shell.breadcrumb")}
      className={grow ? "min-w-0 flex-1" : "min-w-0 shrink"}
      data-testid="header-breadcrumb"
    >
      {group ? (
        <Breadcrumbs.Item>{label("nav.group", group.id, group.label)}</Breadcrumbs.Item>
      ) : null}
      {page ? (
        <Breadcrumbs.Item href={record && item ? item.href : undefined}>{page}</Breadcrumbs.Item>
      ) : null}
      {record ? <Breadcrumbs.Item>{record}</Breadcrumbs.Item> : null}
    </Breadcrumbs>
  );
}

/** Activity's button carries the "needs you" count (R1-08): filled, with words in its name. */
function ActivityButton({
  isOpen,
  tip,
  onPress,
}: {
  isOpen: boolean;
  tip: string;
  onPress: () => void;
}) {
  const badge = useActivityBadge();
  return (
    <TipButton
      aria-expanded={isOpen}
      aria-label={badge.count > 0 ? badge.label : tip}
      className="relative size-11 shrink-0 sm:size-9"
      data-testid="activity-button"
      tip={tip}
      onPress={onPress}
    >
      <Pulse aria-hidden className="size-4" />
      <ActivityBadge className="absolute -end-0.5 -top-0.5" />
    </TipButton>
  );
}

/** The panel buttons: Activity (once something renders it), Assistant, Help. */
function PanelButtons({ chat }: { chat: SupportChatNotice | null }) {
  const t = useT();
  const slot = usePanelSlot();
  const assistant = useAssistant();
  const activity = usePanelRegistered("activity");
  const assistantInSlot = usePanelRegistered("assistant");
  const helpInSlot = usePanelRegistered("help");
  const sm = useMediaQuery("(min-width: 640px)");
  const panelButton = (id: PanelId, tip: string, icon: ReactNode, testId: string) => (
    <TipButton
      aria-expanded={slot.openId === id}
      aria-label={tip}
      data-testid={testId}
      tip={tip}
      onPress={() => slot.toggle(id)}
    >
      {icon}
    </TipButton>
  );
  return (
    <>
      {activity ? (
        <ActivityButton
          isOpen={slot.openId === "activity"}
          tip={t("console.shell.panelActivity")}
          onPress={() => slot.toggle("activity")}
        />
      ) : null}
      {assistantInSlot ? (
        panelButton(
          "assistant",
          t("console.shell.panelAssistant"),
          <AiMark size={16} />,
          "assistant-button",
        )
      ) : (
        // Until the assistant renders in the slot, its own panel opens as today.
        <TipButton
          aria-expanded={assistant.isOpen}
          aria-keyshortcuts="Meta+J Control+J"
          aria-label={t("console.shell.panelAssistant")}
          data-testid="assistant-button"
          tip={t("console.shell.panelAssistant")}
          onPress={() => assistant.toggle()}
        >
          <AiMark size={16} />
        </TipButton>
      )}
      <GuideAnchor guideId="header.help">
        {helpInSlot ? (
          panelButton(
            "help",
            t("console.shell.panelHelp"),
            <CircleQuestion aria-hidden className="size-4" />,
            "help-button",
          )
        ) : (
          <HelpButton chat={chat} wide={sm} />
        )}
      </GuideAnchor>
    </>
  );
}

/**
 * The places the person put in their top bar (Arrange, R1-24): at most six links to pages they may
 * open, in their order, from the large breakpoint up. The current page is bold as well as filled.
 */
function TopPlaces({ places }: { places: readonly { id: string; href: string }[] }) {
  const t = useT();
  const label = useLabel();
  const { pathname } = useLocation();
  if (places.length === 0) return null;
  return (
    <nav
      aria-label={t("console.arrange.topbar")}
      className="hidden shrink-0 items-center gap-0.5 lg:flex"
      data-testid="top-places"
    >
      {places.map((p) => {
        const item = navItemById(p.id);
        const name = label("nav.item", p.id, item?.label ?? p.id);
        const here = pathname === p.href || pathname.startsWith(`${p.href}/`);
        return (
          <Link
            key={p.id}
            aria-current={here ? "page" : undefined}
            className={`inline-flex h-9 items-center rounded-control px-2.5 type-small outline-none focus-visible:ring-2 focus-visible:ring-focus ${
              here ? "bg-default font-semibold text-foreground" : "text-muted hover:bg-default"
            }`}
            to={p.href}
          >
            {name}
          </Link>
        );
      })}
    </nav>
  );
}

/** The sticky glass top bar: history, breadcrumb, then the three panel buttons. */
export function TopBar({ chat = null }: { chat?: SupportChatNotice | null }) {
  const t = useT();
  // A phone shows the title only (ui.md 5g.3): the sections are in the bottom bar, search, the
  // panels and the account in its More sheet.
  const phone = useMediaQuery(PHONE_QUERY);
  const surface = useWorkSurfaceRegistration();
  const views = (surface?.views.length ?? 0) > 0;
  const crumbs = Boolean(surface?.crumbs);
  const canOpen = useCanOpen();
  const { layout } = useConsoleLayout();
  const places = topbarPlaces(layout, canOpen);
  if (phone) {
    return (
      <div
        className={`${GLASS} titlebar-nav flex min-h-14 items-center border-b border-separator ps-2 pe-4 pt-[env(safe-area-inset-top)]`}
        data-testid="top-bar"
      >
        <Trail />
      </div>
    );
  }
  return (
    <div
      className={`${GLASS} titlebar-nav flex min-h-14 items-center gap-1 border-b border-separator ps-1.5 pe-1.5 pt-[env(safe-area-inset-top)] sm:gap-1.5 sm:px-4`}
      data-tauri-drag-region
      data-testid="top-bar"
    >
      <AppLayout.MenuToggle aria-label={t("console.shell.openNavigation")} className="size-11" />
      <HistoryButtons />
      {crumbs ? (
        <WorkSurfaceCrumbs label={t("console.shell.breadcrumb")} />
      ) : (
        <Trail grow={!surface && places.length === 0} />
      )}
      <TopPlaces places={places} />
      {views ? <WorkSurfaceViews /> : null}
      {surface ? <WorkSurfaceToolsSlot /> : null}
      {surface || places.length > 0 ? <div className="flex-1" /> : null}
      <PanelButtons chat={chat} />
    </div>
  );
}
