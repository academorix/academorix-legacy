/*
 * Previous / next in a record drawer (apps/academorix/docs/src/internal/standards/ui.md "Record drawers: previous and next"):
 * "5 of 7" in the list's current filters and order, and the list's own J / K keys while the
 * drawer is open. A list publishes its order with `usePublishListOrder(key, ids)` (a resource
 * table does it for every table under its `tableId`); the drawer asks
 * `useRecordPager({ list, id, onMove })` and draws `<RecordPager pager={...} />` in its header.
 * Nothing shows when the record is not in the list's current view. Words come from
 * `ConsoleKitProvider`. Moved from apps/oversight/oversight/src/components/kit-console/record-pager.tsx
 * (ACA-1292); the list order itself is `record-order.ts`.
 */
import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { IconButton } from "./icon-button";
import { useKitText } from "./kit-text";
import {
  pagerPosition,
  publishListOrder,
  readListOrder,
  subscribeListOrders,
  withdrawListOrder,
  type PagerPosition,
} from "./core/record-order";

/** The keys the pager binds, as the console's `SHORTCUTS.rowPrev` / `rowNext`. */
export const PAGER_KEYS = { prev: "K", next: "J" } as const;

/**
 * Publish the order a list shows now, under `key`, for as long as the list is mounted.
 *
 * @param key - the list's key (a table's `tableId`)
 * @param ids - the record ids in the order the list shows them
 */
export function usePublishListOrder(key: string, ids: readonly string[]): void {
  const [owner] = useState(() => Symbol(key));
  useEffect(() => publishListOrder(key, ids, owner), [key, ids, owner]);
  useEffect(() => () => withdrawListOrder(key, owner), [key, owner]);
}

/** What a drawer tells the pager. */
export interface RecordPagerSpec {
  /** The list's key (a table's `tableId`). */
  list: string;
  /** The record the drawer shows. */
  id: string | null | undefined;
  /** Show another record in this drawer (replace the drawer's entry in the address). */
  onMove(id: string): void;
}

/** Where the record sits, and the move to its neighbour. */
export interface RecordPagerState extends PagerPosition {
  move(dir: "prev" | "next"): void;
}

/** The button that should take focus after a move (the drawer may remount its header). */
let focusAfterMove: "prev" | "next" | null = null;

/**
 * The pager of one drawer.
 *
 * @param spec - the list, the record and the move; none for a drawer outside a list
 * @returns the position and the move, or null when the record is not in the list's current view
 */
export function useRecordPager(spec: RecordPagerSpec | undefined): RecordPagerState | null {
  const key = spec?.list ?? "";
  const ids = useSyncExternalStore(subscribeListOrders, () => readListOrder(key));
  const pos = pagerPosition(ids, spec?.id);
  const onMove = spec?.onMove;
  const prev = pos?.prev;
  const next = pos?.next;
  const move = useCallback(
    (dir: "prev" | "next") => {
      const target = dir === "next" ? next : prev;
      if (!target || !onMove) return;
      focusAfterMove = dir;
      onMove(target);
    },
    [prev, next, onMove],
  );
  return pos ? { ...pos, move } : null;
}

/**
 * Whether a key press is the person typing (the pager's keys rest then).
 *
 * @param target - the event's target
 * @returns true for a field, a text area, a select or editable content
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/**
 * "5 of 7" with previous / next; nothing when the record is not in the list's current view.
 *
 * @param props.pager - from `useRecordPager`
 * @param props.className - extra classes for the buttons
 * @param props.isDisabled - another layer is on top of this drawer: the keys and the buttons rest
 */
export function RecordPager({
  pager,
  className,
  isDisabled = false,
}: {
  pager: RecordPagerState | null;
  /** Extra classes for the buttons. */
  className?: string;
  /** Another layer is on top of this drawer: the keys and the buttons rest. */
  isDisabled?: boolean;
}) {
  const text = useKitText();
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const move = pager?.move;
  const live = Boolean(pager && pager.total > 1 && !isDisabled);

  // J / K: the list's own row keys, bound while the drawer is open and nothing is being typed.
  useEffect(() => {
    if (!live || !move) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      const key = event.key.toUpperCase();
      if (key !== PAGER_KEYS.prev && key !== PAGER_KEYS.next) return;
      event.preventDefault();
      move(key === PAGER_KEYS.prev ? "prev" : "next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, move]);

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
    const Icon = dir === "prev" ? ChevronUp : ChevronDown;
    return (
      <IconButton
        ref={dir === "prev" ? prevRef : nextRef}
        className={className}
        isDisabled={isDisabled || !(dir === "prev" ? pager.prev : pager.next)}
        label={dir === "prev" ? text.pagerPrevious : text.pagerNext}
        shortcut={PAGER_KEYS[dir]}
        onPress={() => pager.move(dir)}
      >
        <Icon aria-hidden className="size-4" />
      </IconButton>
    );
  };
  return (
    <div aria-label={text.pagerLabel} className="flex shrink-0 items-center gap-0.5" role="group">
      <span
        aria-live="polite"
        className={clsx(
          "px-1 text-sm text-muted tabular-nums",
          className && ["rounded-control py-1", className],
        )}
      >
        {text.pagerPosition(pager.index, pager.total)}
      </span>
      {button("prev")}
      {button("next")}
    </div>
  );
}

/**
 * A record drawer's pager in one piece: reads the list's order and draws the control.
 *
 * @param props.spec - the list, the record and the move
 * @param props.className - extra classes for the buttons
 * @param props.isDisabled - another layer is on top of this drawer
 */
export function RecordPagerControl({
  spec,
  className,
  isDisabled,
}: {
  spec: RecordPagerSpec;
  className?: string;
  isDisabled?: boolean;
}) {
  return <RecordPager className={className} isDisabled={isDisabled} pager={useRecordPager(spec)} />;
}
