import { useEffect, useRef, type RefObject } from "react";

import { SHORTCUTS, isTypingTarget } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";

import { escapeAction } from "./list-model";

/*
 * The list's keys (R1-12): J / K move between rows, X selects the focused row, Enter opens it
 * (the grid's own row action, or the card's button), Esc clears the selection. One hook for
 * every list built from the anatomy, so a list that is not a `ResourceTable` (Athletes, paged
 * by the server) has the same keys. J, K and X are the page shortcuts from `SHORTCUTS`; they
 * never fire while a field has the focus.
 */

const ROWS = 'tbody [role="row"], li[data-row-id]';

/** The id of a row element: the grid's `data-key`, a card's or a cell's `data-row-id`. */
export function rowIdOf(el: HTMLElement): string | null {
  return (
    el.dataset.key ??
    el.dataset.rowId ??
    el.querySelector<HTMLElement>("[data-row-id]")?.dataset.rowId ??
    null
  );
}

export function useListKeys({
  bodyRef,
  hasRows,
  selectable,
  selectedCount,
  isSelected,
  onToggle,
  onClear,
}: {
  bodyRef: RefObject<HTMLElement | null>;
  hasRows: boolean;
  selectable: boolean;
  selectedCount: number;
  isSelected: (id: string) => boolean;
  onToggle: (id: string, on: boolean) => void;
  onClear: () => void;
}) {
  const els = () => [...(bodyRef.current?.querySelectorAll<HTMLElement>(ROWS) ?? [])];
  const focused = () => els().find((el) => el.contains(document.activeElement));
  const move = (by: 1 | -1) => {
    const list = els();
    if (!list.length) return;
    const at = list.findIndex((el) => el.contains(document.activeElement));
    const next = list[at < 0 ? 0 : Math.max(0, Math.min(list.length - 1, at + by))]!;
    const target =
      next.tagName === "LI"
        ? (next.querySelector<HTMLElement>("button, input, [tabindex]") ?? next)
        : next;
    target.focus();
    target.scrollIntoView({ block: "nearest" });
  };
  useShortcut(SHORTCUTS.rowNext, () => move(1), hasRows);
  useShortcut(SHORTCUTS.rowPrev, () => move(-1), hasRows);
  useShortcut(
    SHORTCUTS.rowSelect,
    () => {
      const el = focused();
      const id = el ? rowIdOf(el) : null;
      if (id) onToggle(id, !isSelected(id));
    },
    selectable && hasRows,
  );

  // Esc: bubbling, so a dialog, menu or popover that took the key (and stopped it) keeps it.
  const latest = useRef({ selectedCount, onClear });
  useEffect(() => {
    latest.current = { selectedCount, onClear };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const act = escapeAction({
        selectedCount: latest.current.selectedCount,
        overlayOpen: Boolean(
          document.querySelector(
            '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-trigger][aria-expanded="true"]',
          ),
        ),
        typing: isTypingTarget(e.target),
        handled: e.defaultPrevented,
      });
      if (act === "clear") latest.current.onClear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
