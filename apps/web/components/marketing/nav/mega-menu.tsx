"use client";

import { ChevronDown } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import type { LinkRef, NavMenu } from "@/lib/marketing/content";

import { useSiteCopy } from "../../site/site-copy";
import { Badge } from "../badge";
import { isActiveHref, linkFocus } from "../nav-utils";
import { MenuContent } from "./menu-content";

const OPEN_DELAY = 80;
const CLOSE_DELAY = 150;
/** Extra delay before switching menus while the pointer heads down towards the open panel (the "safe triangle"). */
const AIM_DELAY = 260;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
const SPRING = { type: "spring", stiffness: 420, damping: 38, mass: 0.9 } as const;
/** The panel's entrance: a 180ms fade + scale (size changes between menus keep the spring). */
const ENTER = { duration: 0.18, ease: [0.2, 0, 0, 1] } as const;

function menuActive(pathname: string, menu: NavMenu) {
  if (menu.href) return isActiveHref(pathname, menu.href);
  return menu.groups?.some((g) => g.items.some((i) => isActiveHref(pathname, i.href))) ?? false;
}

/** Measures an element's size and keeps it current. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [node, setNode] = useState<T | null>(null);
  // Ignore null: an exiting panel unmounting must not detach the one that replaced it.
  const setRef = useCallback((el: T | null) => {
    if (!el) return;
    ref.current = el;
    setNode(el);
  }, []);
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => setSize({ width: node.offsetWidth, height: node.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);
  return [setRef, size] as const;
}

/**
 * Desktop mega-menu (≥ 1024px). One floating panel morphs its size between menus while the
 * content cross-fades; an active pill slides between triggers; the page dims behind.
 *
 * Pointer: opens after 80ms, closes 150ms after leaving; while the pointer is travelling down
 * towards the open panel, crossing another trigger doesn't switch menus straight away.
 * Keyboard (disclosure-navigation pattern): ←/→ between triggers, ↓/Enter/Space opens,
 * Tab moves into the panel, Esc closes and returns focus. Route change and outside click
 * close it. Motion: the panel fades and scales in over 180ms and morphs its size between
 * menus; the Solutions preview crossfades. Reduced motion: no morph, no scale, instant.
 */
export function MegaMenu({
  menus,
  footerLinks,
  pathname,
  trustArt,
  onOpenChange,
}: {
  menus: NavMenu[];
  footerLinks: LinkRef[];
  pathname: string;
  /** The trust rail's art, rendered on the server (MenuContent `trustArt`). */
  trustArt?: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const reduce = useReducedMotion();
  const { chrome } = useSiteCopy().settings;
  const base = useId();
  const navRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const heading = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  /** A menu opened by click or keyboard stays open until dismissed; a hover-opened one closes on leave. */
  const sticky = useRef(false);
  const [contentRef, size] = useSize<HTMLDivElement>();

  useEffect(() => setMounted(true), []);
  useEffect(() => onOpenChange?.(open !== null), [open, onOpenChange]);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const schedule = (fn: () => void, ms: number) => {
    clear();
    timer.current = setTimeout(fn, ms);
  };
  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(null);
  }, []);

  useEffect(() => close(), [pathname, close]);
  useEffect(() => () => clear(), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const triggerFor = (key: string) =>
    navRef.current?.querySelector<HTMLElement>(`[data-menu="${key}"]`) ?? null;
  const tops = () => Array.from(navRef.current?.querySelectorAll<HTMLElement>("[data-top]") ?? []);
  const panelFocusables = () =>
    Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);

  const onPointerMove = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const p = { x: e.clientX, y: e.clientY };
    if (lastPoint.current)
      heading.current = { dx: p.x - lastPoint.current.x, dy: p.y - lastPoint.current.y };
    lastPoint.current = p;
  };

  const hoverTrigger = (key: string | null) => {
    if (!open) {
      if (key)
        schedule(() => {
          sticky.current = false;
          setOpen(key);
        }, OPEN_DELAY);
      return;
    }
    if (key === open) {
      clear();
      return;
    }
    const { dx, dy } = heading.current;
    const aimingAtPanel = dy > 0 && dy >= Math.abs(dx) * 0.6;
    schedule(() => setOpen(key), aimingAtPanel ? AIM_DELAY : OPEN_DELAY);
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLElement>, menu: NavMenu) => {
    const list = tops();
    const i = list.indexOf(e.currentTarget);
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    if (
      e.key === (rtl ? "ArrowLeft" : "ArrowRight") ||
      e.key === (rtl ? "ArrowRight" : "ArrowLeft")
    ) {
      e.preventDefault();
      const step = e.key === (rtl ? "ArrowLeft" : "ArrowRight") ? 1 : -1;
      const next = list[(i + step + list.length) % list.length];
      next?.focus();
      if (open && next?.dataset.menu) setOpen(next.dataset.menu);
      else if (open) setOpen(null);
      return;
    }
    if (!menu.groups) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      sticky.current = true;
      setOpen(menu.key);
      requestAnimationFrame(() => requestAnimationFrame(() => panelFocusables()[0]?.focus()));
    } else if (e.key === "Tab" && !e.shiftKey && open === menu.key) {
      const first = panelFocusables()[0];
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      const t = triggerFor(open);
      close();
      t?.focus();
      return;
    }
    if (e.key !== "Tab") return;
    const els = panelFocusables();
    const trigger = triggerFor(open);
    if (e.shiftKey && document.activeElement === els[0]) {
      e.preventDefault();
      trigger?.focus();
    } else if (!e.shiftKey && document.activeElement === els[els.length - 1]) {
      e.preventDefault();
      const list = tops();
      const next = trigger ? list[list.indexOf(trigger) + 1] : undefined;
      close();
      next?.focus();
    }
  };

  const openMenu = menus.find((m) => m.key === open && m.groups);
  const panelId = `${base}-panel`;

  return (
    <MotionConfig reducedMotion="user">
      <nav
        ref={navRef}
        aria-label={chrome.mainNavLabel}
        className="ms-3 hidden lg:block xl:ms-6"
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            const t = triggerFor(open);
            close();
            t?.focus();
          }
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse" && open) clear();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && !sticky.current)
            schedule(() => setOpen(null), CLOSE_DELAY);
        }}
        onPointerMove={onPointerMove}
        onBlur={(e) => {
          if (open && !navRef.current?.contains(e.relatedTarget as Node | null)) close();
        }}
      >
        <ul className="relative flex items-center">
          {menus.map((menu) => {
            const active = menuActive(pathname, menu);
            const expanded = open === menu.key;
            const cls = cn(
              "relative inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-(--motion-instant) xl:px-3",
              expanded || active ? "text-foreground" : "text-muted hover:text-foreground",
              linkFocus,
            );
            const pill = expanded ? (
              <motion.span
                aria-hidden
                className="absolute inset-0 -z-[1] rounded-full bg-surface-secondary shadow-[inset_0_0_0_1px_var(--separator)]"
                layoutId={`${base}-pill`}
                transition={reduce ? { duration: 0 } : SPRING}
              />
            ) : null;
            const mark = active ? (
              <span
                aria-hidden
                className="absolute inset-x-3 -bottom-[15px] h-1 bg-mark [transform:skewX(var(--lean))]"
              />
            ) : null;
            return (
              <li
                key={menu.key}
                className="relative isolate"
                onPointerEnter={(e) =>
                  e.pointerType === "mouse" && hoverTrigger(menu.groups ? menu.key : null)
                }
              >
                {menu.groups ? (
                  <button
                    aria-controls={expanded ? panelId : undefined}
                    aria-expanded={expanded}
                    className={cls}
                    data-menu={menu.key}
                    data-top=""
                    type="button"
                    onClick={() => {
                      clear();
                      sticky.current = !expanded;
                      setOpen(expanded ? null : menu.key);
                    }}
                    onKeyDown={(e) => onTriggerKey(e, menu)}
                  >
                    {pill}
                    {menu.title}
                    {menu.badge ? <Badge tone="new">{menu.badge}</Badge> : null}
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        "size-3.5 transition-transform duration-(--motion-snap) motion-reduce:transition-none",
                        expanded && "rotate-180",
                      )}
                    />
                    {mark}
                  </button>
                ) : (
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={cls}
                    data-top=""
                    href={menu.href ?? "/"}
                    onKeyDown={(e) => onTriggerKey(e, menu)}
                  >
                    {menu.title}
                    {menu.badge ? <Badge tone="new">{menu.badge}</Badge> : null}
                    {mark}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>

        {/* The floating panel, centred under the header. A 12px bridge keeps hover alive across the gap. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 top-full flex justify-center px-4 pt-3",
            !openMenu && "invisible",
          )}
        >
          <AnimatePresence>
            {openMenu ? (
              <motion.div
                ref={panelRef}
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  width: size?.width ?? "auto",
                  height: size?.height ?? "auto",
                }}
                className="pointer-events-auto relative overflow-hidden rounded-(--radius-lg) border border-separator bg-background shadow-[0_24px_64px_-16px_oklch(0_0_0/0.35),var(--overlay-shadow)]"
                exit={{
                  opacity: 0,
                  y: reduce ? 0 : -4,
                  scale: reduce ? 1 : 0.97,
                  transition: { duration: reduce ? 0 : 0.15, ease: [0.4, 0, 1, 1] },
                }}
                id={panelId}
                initial={{
                  opacity: 0,
                  y: reduce ? 0 : -6,
                  scale: reduce ? 1 : 0.97,
                  width: size?.width ?? "auto",
                  height: size?.height ?? "auto",
                }}
                style={{ transformOrigin: "top center" }}
                transition={
                  reduce ? { duration: 0 } : { ...SPRING, opacity: ENTER, scale: ENTER, y: ENTER }
                }
                onKeyDown={onPanelKey}
              >
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.div
                    key={openMenu.key}
                    ref={contentRef}
                    animate={{ opacity: 1, x: 0 }}
                    className="absolute start-0 top-0"
                    exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }}
                    initial={{ opacity: 0, x: reduce ? 0 : 8 }}
                    transition={{ duration: reduce ? 0 : 0.2, delay: reduce ? 0 : 0.04 }}
                  >
                    <MenuContent
                      footerLinks={footerLinks}
                      menu={openMenu}
                      pathname={pathname}
                      trustArt={trustArt}
                      onNavigate={close}
                    />
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </nav>
      {mounted
        ? createPortal(
            <AnimatePresence>
              {openMenu ? (
                <motion.div
                  key="scrim"
                  animate={{ opacity: 1 }}
                  aria-hidden
                  className="fixed inset-0 z-30 hidden bg-night/25 backdrop-blur-[3px] lg:block dark:bg-night/50"
                  data-testid="mega-menu-scrim"
                  exit={{ opacity: 0 }}
                  initial={{ opacity: 0 }}
                  transition={{ duration: reduce ? 0 : 0.18 }}
                />
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </MotionConfig>
  );
}
