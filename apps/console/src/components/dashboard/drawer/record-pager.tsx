import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router";

import {
  ShortcutKbd,
  useAriaKeyShortcuts,
} from "@/components/platform/command-center/shortcut-kbd";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useT } from "@/components/i18n/i18n";

import { useOptionalOverlayLayer } from "./layer";
import {
  pagerPosition,
  publishListOrder,
  readListOrder,
  subscribeListOrders,
  swapPathId,
  withdrawListOrder,
  type PagerPosition,
} from "./record-order";

/*
 * Previous / next in a record drawer (T18): "5 of 7" in the list's current filter and sort, the
 * list's own J / K keys while the drawer is open (unless the person turned single-key shortcuts
 * off in Preferences; the buttons stay), and the unsaved-changes prompt before moving.
 * A list publishes its order with `usePublishListOrder(key, ids)` (ResourceTable does it for
 * every table under its `tableId`); the drawer asks `useRecordPager({ list, id, onMove })` and
 * draws `<RecordPager pager={…} />` in its header. An edit drawer can also offer "Save and next"
 * by calling `pager.move("next", { saved: true })` after its save.
 */

/** Publish the order a list shows now, under `key`, for as long as the list is mounted. */
export function usePublishListOrder(key: string, ids: readonly string[]): void {
  const [owner] = useState(() => Symbol(key));
  useEffect(() => publishListOrder(key, ids, owner), [key, ids, owner]);
  useEffect(() => () => withdrawListOrder(key, owner), [key, owner]);
}

export interface RecordPagerSpec {
  /** The list's key (a ResourceTable's `tableId`, which defaults to its `csvFilename`). */
  list: string;
  /** The record the drawer shows. */
  id: string | null | undefined;
  /** Show another record in this drawer (navigate with `replace`, or set the open id). */
  onMove(id: string): void;
}

export interface RecordPagerState extends PagerPosition {
  /** Move, asking first when the drawer has unsaved changes; `saved` skips the ask. */
  move(dir: "prev" | "next", opts?: { saved?: boolean }): void;
}

/** The button that should take focus after a move (the drawer may remount its header). */
let focusAfterMove: "prev" | "next" | null = null;

export function useRecordPager(spec: RecordPagerSpec | undefined): RecordPagerState | null {
  const key = spec?.list ?? "";
  const ids = useSyncExternalStore(subscribeListOrders, () => readListOrder(key));
  const pos = pagerPosition(ids, spec?.id);
  const layer = useOptionalOverlayLayer();
  const onMove = spec?.onMove;
  const prev = pos?.prev;
  const next = pos?.next;
  const move = useCallback(
    (dir: "prev" | "next", opts?: { saved?: boolean }) => {
      const target = dir === "next" ? next : prev;
      if (!target || !onMove) return;
      const run = () => {
        focusAfterMove = dir;
        onMove(target);
      };
      if (opts?.saved || !layer) {
        layer?.setDirty(false);
        run();
      } else layer.guard(run);
    },
    [prev, next, onMove, layer],
  );
  return pos ? { ...pos, move } : null;
}

/** "5 of 7" with previous / next; nothing when the record is not in the list's current view. */
export function RecordPager({
  pager,
  className,
}: {
  pager: RecordPagerState | null;
  /** Extra classes for the buttons (a floating header puts them on a blurred chip). */
  className?: string;
}) {
  const t = useT();
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const move = pager?.move;
  // J / K are single-key shortcuts: when they are off the keys, hints and aria names go.
  const ariaPrev = useAriaKeyShortcuts(SHORTCUTS.rowPrev);
  const ariaNext = useAriaKeyShortcuts(SHORTCUTS.rowNext);
  useShortcut(SHORTCUTS.rowPrev, () => move?.("prev"), Boolean(pager?.prev));
  useShortcut(SHORTCUTS.rowNext, () => move?.("next"), Boolean(pager?.next));
  const index = pager?.index;
  useEffect(() => {
    if (!focusAfterMove || index === undefined) return;
    const el = (focusAfterMove === "prev" ? prevRef : nextRef).current;
    focusAfterMove = null;
    // A disabled end of the list can't hold focus: fall back to the other button.
    (el && !el.disabled ? el : (prevRef.current ?? nextRef.current))?.focus();
  }, [index]);
  if (!pager || pager.total < 2) return null;
  const button = (dir: "prev" | "next") => {
    const label =
      dir === "prev" ? t("console.drawer.pager.previous") : t("console.drawer.pager.next");
    const shortcut = dir === "prev" ? SHORTCUTS.rowPrev : SHORTCUTS.rowNext;
    const Icon = dir === "prev" ? ChevronUp : ChevronDown;
    return (
      <Tooltip delay={300}>
        <Button
          ref={dir === "prev" ? prevRef : nextRef}
          isIconOnly
          aria-keyshortcuts={dir === "prev" ? ariaPrev : ariaNext}
          aria-label={label}
          className={className}
          isDisabled={!(dir === "prev" ? pager.prev : pager.next)}
          size="sm"
          variant="ghost"
          onPress={() => pager.move(dir)}
        >
          <Icon aria-hidden className="size-4" />
        </Button>
        <Tooltip.Content placement="bottom">
          <span className="flex items-center gap-2">
            {label}
            <ShortcutKbd shortcut={shortcut} />
          </span>
        </Tooltip.Content>
      </Tooltip>
    );
  };
  return (
    <div
      aria-label={t("console.drawer.pager.label")}
      className="flex shrink-0 items-center gap-0.5"
      role="group"
    >
      <span
        aria-live="polite"
        className={clsx(
          "type-small px-1 text-muted tabular-nums",
          className && ["rounded-surface py-1", className],
        )}
      >
        {t("console.drawer.pager.position", { index: pager.index, total: pager.total })}
      </span>
      {button("prev")}
      {button("next")}
    </div>
  );
}

/**
 * `onMove` for a route drawer (`/teams/:teamId/edit`, `/people/staff/:id?tab=…`): the same route
 * for the other record, same query (the open tab), replacing history so Back leaves the drawer.
 */
export function useRouteRecordMove(id: string | null | undefined): (next: string) => void {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return useCallback(
    (next: string) => {
      if (!id) return;
      void navigate({ pathname: swapPathId(pathname, id, next), search }, { replace: true });
    },
    [navigate, pathname, search, id],
  );
}

/** A record drawer's pager in one piece: reads the list's order and draws the control. */
export function RecordPagerControl({
  spec,
  className,
}: {
  spec: RecordPagerSpec;
  className?: string;
}) {
  return <RecordPager className={className} pager={useRecordPager(spec)} />;
}
