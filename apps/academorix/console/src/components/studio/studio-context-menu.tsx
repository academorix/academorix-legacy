/**
 * Accessible context menu for the Coach Studio board editor (spec 056 §23).
 * Positioned at a client point, clamped to the viewport, with full keyboard support
 * (ArrowUp/Down roving, Home/End, Enter/Space to activate, Escape/Tab to close).
 * RTL-safe: the point is physical (viewport pixels), not layout-directional.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useT } from "@/components/i18n/i18n";

import type { MenuActionId, MenuItem } from "./context-menu-model";
import { useStudioPortal } from "./studio-page";

/** Props for the StudioContextMenu component. */
export interface StudioContextMenuProps {
  /** Items to render (from `menuItems()`). */
  items: MenuItem[];
  /** Viewport X coordinate (from `clientX` in a contextmenu event). */
  x: number;
  /** Viewport Y coordinate (from `clientY` in a contextmenu event). */
  y: number;
  /** Accessible label for the menu. */
  label: string;
  /** Called when an item is activated (Enter/Space/click). */
  onAction: (id: MenuActionId) => void;
  /** Called when the menu should close (Escape, Tab, click outside, scroll, blur). */
  onClose: () => void;
}

/**
 * Context menu rendered through a portal, positioned at a client point.
 * Focuses the first enabled item on open, roves with ArrowUp/Down (with wrap),
 * and closes on Escape, Tab, click outside, scroll, or window blur.
 */
export function StudioContextMenu({
  items,
  x,
  y,
  label,
  onAction,
  onClose,
}: StudioContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Inside the editor's focus modal the menu portals into it (the modal keeps focus in itself).
  const container = useStudioPortal();
  const [position, setPosition] = useState({ left: x, top: y });
  const [focusIndex, setFocusIndex] = useState(() => {
    const firstEnabled = items.findIndex((item) => !item.disabled);
    return firstEnabled >= 0 ? firstEnabled : 0;
  });

  // Measure and clamp to viewport after mount.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = x;
    let top = y;

    // Flip if overflowing right edge.
    if (left + rect.width > vw) {
      left = Math.max(0, x - rect.width);
    }
    // Flip if overflowing bottom edge.
    if (top + rect.height > vh) {
      top = Math.max(0, y - rect.height);
    }

    // rtl-physical: viewport coordinates are physical, not layout-directional
    setPosition({ left, top });
  }, [x, y]);

  // Restore focus on close. Captured once, in the first render's state initialiser, before any
  // effect moves focus into the menu (never a ref written while rendering).
  const [lastFocused] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  useEffect(() => {
    return () => {
      if (lastFocused && lastFocused.isConnected) lastFocused.focus();
    };
  }, [lastFocused]);

  // Focus management: on open, focus the first enabled item.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const buttons = el.querySelectorAll<HTMLButtonElement>(
      'button[role="menuitem"], button[role="menuitemradio"]',
    );
    const target = buttons[focusIndex];
    if (target) {
      target.focus();
    }
  }, [focusIndex]);

  // Close on click outside, scroll, or window blur.
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleScroll = () => onClose();
    const handleBlur = () => onClose();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    // Wait for next tick to avoid the opening click.
    const timer = setTimeout(() => {
      document.addEventListener("pointerdown", handleClick);
      document.addEventListener("scroll", handleScroll, { capture: true });
      window.addEventListener("blur", handleBlur);
      document.addEventListener("keydown", handleKeyDown, { capture: true });
    }, 0);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", handleClick);
      document.removeEventListener("scroll", handleScroll, { capture: true });
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [onClose]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const enabledIndices = items.map((item, i) => (item.disabled ? -1 : i)).filter((i) => i >= 0);

    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(focusIndex);
    let nextPos = currentPos;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        nextPos = (currentPos + 1) % enabledIndices.length;
        setFocusIndex(enabledIndices[nextPos]!);
        break;

      case "ArrowUp":
        e.preventDefault();
        nextPos = (currentPos - 1 + enabledIndices.length) % enabledIndices.length;
        setFocusIndex(enabledIndices[nextPos]!);
        break;

      case "Home":
        e.preventDefault();
        setFocusIndex(enabledIndices[0]!);
        break;

      case "End":
        e.preventDefault();
        setFocusIndex(enabledIndices[enabledIndices.length - 1]!);
        break;

      case "Tab":
        e.preventDefault();
        onClose();
        break;

      case "Enter":
      case " ": {
        e.preventDefault();
        const item = items[focusIndex];
        if (item && !item.disabled) {
          onAction(item.id);
          onClose();
        }
        break;
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  if (items.length === 0 || !container) return null;

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-testid="studio-context-menu"
      tabIndex={-1}
      className="fixed z-50 min-w-[180px] rounded-surface border border-border bg-overlay shadow-overlay motion-overlay"
      style={{
        // rtl-physical: viewport coordinates are physical, not layout-directional
        left: position.left,
        top: position.top,
      }}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
    >
      {items.map((item, i) => (
        <MenuItemButton
          key={item.id}
          item={item}
          isFocused={i === focusIndex}
          onClick={() => {
            if (!item.disabled) {
              onAction(item.id);
              onClose();
            }
          }}
        />
      ))}
    </div>,
    container,
  );
}

function MenuItemButton({
  item,
  isFocused,
  onClick,
}: {
  item: MenuItem;
  isFocused: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);

  const hasSeparator = item.separatorBefore;
  const inner = (
    <button
      ref={ref}
      role={item.checked !== undefined ? "menuitemradio" : "menuitem"}
      aria-checked={item.checked !== undefined ? item.checked : undefined}
      aria-disabled={item.disabled || undefined}
      tabIndex={isFocused ? 0 : -1}
      className={[
        "flex w-full items-center gap-2 px-3 py-2 text-start type-small",
        item.disabled
          ? "cursor-not-allowed text-disabled"
          : item.danger
            ? "text-danger hover:bg-danger-soft"
            : "hover:bg-surface-secondary",
      ].join(" ")}
      disabled={item.disabled}
      onClick={onClick}
    >
      {item.checked !== undefined ? (
        <span className="w-4 text-center">{item.checked ? "●" : ""}</span>
      ) : null}
      <span>{t(item.labelKey)}</span>
    </button>
  );

  if (hasSeparator) {
    return (
      <>
        <hr role="separator" className="my-1 border-border" />
        {inner}
      </>
    );
  }

  return inner;
}
