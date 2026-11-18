import { Label, Menu, Popover, Separator } from "@heroui/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ShortcutKbd } from "./command-center/shortcut-kbd";
import { SheetMenu, useSheetOverlays } from "./responsive-menu";
import { PhoneSheet } from "./shell/phone-sheet";
import type { CommandShortcut } from "./command-center/registry";

/*
 * ContextMenu (backlog 3D.17): the platform's right-click menu. A HeroUI `Menu` in a HeroUI
 * `Popover` anchored at the pointer; long-press opens it on touch, and the keyboard's menu key
 * (or Shift+F10) opens it at the focused element. It never invents actions: a host hands it the
 * same list its visible `•••` menu shows, so nothing is reachable only by right-click. Actions
 * placed through the action system (`toContextMenu`) arrive here with their state: "not now"
 * shows disabled with its reason, and a bound key is drawn at the end of the item.
 */

export interface ContextMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  /** Not now: the item is disabled and this sentence sits under its label. */
  disabledReason?: string;
  /** Drawn at the end of the item. */
  shortcut?: CommandShortcut;
}

export interface ContextMenuSpec {
  /** Accessible name of the menu ("Actions for Sara Ali"). */
  label: string;
  actions: readonly ContextMenuAction[];
  onAction: (id: string) => void;
}

const LONG_PRESS_MS = 500;
const MOVE_SLOP = 10;

/**
 * Where the menu opens: the pointer, or (keyboard, which reports 0,0) the target's start
 * corner below it. Physical viewport pixels; the popover flips itself at the edges.
 */
export function menuPoint(
  client: { x: number; y: number },
  rect: { left: number; right: number; bottom: number },
  rtl: boolean,
): { x: number; y: number } {
  if (client.x !== 0 || client.y !== 0) return client;
  return { x: rtl ? rect.right : rect.left, y: rect.bottom };
}

/**
 * Wraps a region; `getMenu` resolves the element that was right-clicked to a menu, or null to
 * leave the browser's own menu alone (text selection, links, an empty area).
 */
export function ContextMenu({
  getMenu,
  children,
  className,
}: {
  getMenu: (target: Element) => ContextMenuSpec | null;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState<{ spec: ContextMenuSpec; x: number; y: number } | null>(null);
  const sheet = useSheetOverlays();
  const anchor = useRef<HTMLSpanElement>(null);
  const press = useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null);

  const show = useCallback(
    (target: EventTarget | null, x: number, y: number): boolean => {
      if (!(target instanceof Element)) return false;
      // Selected text keeps the browser's menu (Copy).
      if (window.getSelection()?.toString()) return false;
      const spec = getMenu(target);
      if (!spec || spec.actions.length === 0) return false;
      const rtl = getComputedStyle(target).direction === "rtl";
      setOpen({ spec, ...menuPoint({ x, y }, target.getBoundingClientRect(), rtl) });
      return true;
    },
    [getMenu],
  );

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(
    () => () => {
      if (press.current) window.clearTimeout(press.current.timer);
    },
    [],
  );

  const safe = open?.spec.actions.filter((a) => a.tone !== "danger") ?? [];
  const danger = open?.spec.actions.filter((a) => a.tone === "danger") ?? [];
  const item = (a: ContextMenuAction) => (
    <Menu.Item
      key={a.id}
      id={a.id}
      isDisabled={a.disabledReason !== undefined}
      textValue={a.disabledReason ? `${a.label}. ${a.disabledReason}` : a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <Label>{a.label}</Label>
        {a.disabledReason ? (
          <span className="type-small text-muted">{a.disabledReason}</span>
        ) : null}
      </span>
      {a.shortcut && a.disabledReason === undefined ? <ShortcutKbd shortcut={a.shortcut} /> : null}
    </Menu.Item>
  );

  return (
    <div
      className={className}
      onContextMenu={(e) => {
        if (show(e.target, e.clientX, e.clientY)) e.preventDefault();
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") return;
        cancelPress();
        const { target, clientX: x, clientY: y } = e;
        const timer = window.setTimeout(() => {
          if (press.current && show(target, x, y)) press.current.fired = true;
        }, LONG_PRESS_MS);
        press.current = { timer, x, y, fired: false };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_SLOP)
          cancelPress();
      }}
      onPointerCancel={cancelPress}
      onPointerUp={() => {
        if (press.current && !press.current.fired) cancelPress();
        // A fired press waits for its click (swallowed below); drop it if none comes.
        else if (press.current) window.setTimeout(cancelPress, 400);
      }}
      onClickCapture={(e) => {
        // The finger lifting after a long-press must not also open the row.
        if (press.current?.fired) {
          e.preventDefault();
          e.stopPropagation();
          cancelPress();
        }
      }}
    >
      {children}
      {open && sheet ? (
        <PhoneSheet
          ariaLabel={open.spec.label}
          isOpen
          testId="context-sheet"
          onOpenChange={(o) => {
            if (!o) setOpen(null);
          }}
        >
          <SheetMenu
            label={open.spec.label}
            items={open.spec.actions}
            onAction={(id) => {
              const spec = open.spec;
              setOpen(null);
              spec.onAction(id);
            }}
          />
        </PhoneSheet>
      ) : null}
      {open && !sheet
        ? createPortal(
            <span
              ref={anchor}
              aria-hidden
              className="pointer-events-none fixed size-0"
              // rtl-physical: viewport coordinates are physical, not layout-directional
              style={{ left: open.x, top: open.y }}
            />,
            document.body,
          )
        : null}
      {open && !sheet ? (
        <Popover.Content
          isOpen
          className="min-w-[220px]"
          placement="bottom start"
          triggerRef={anchor}
          onOpenChange={(o) => {
            if (!o) setOpen(null);
          }}
        >
          <Menu
            autoFocus="first"
            aria-label={open.spec.label}
            onAction={(key) => {
              const spec = open.spec;
              setOpen(null);
              spec.onAction(String(key));
            }}
          >
            <Menu.Section>{safe.map(item)}</Menu.Section>
            {safe.length && danger.length ? <Separator /> : null}
            {danger.length ? <Menu.Section>{danger.map(item)}</Menu.Section> : null}
          </Menu>
        </Popover.Content>
      ) : null}
    </div>
  );
}
