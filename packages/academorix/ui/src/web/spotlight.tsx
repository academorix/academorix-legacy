import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { placeCard, ringRect, trapTarget, type Placement, type Rect } from "./spotlight-model";

/*
 * Spotlight (console tour, lead ruling 19 Nov; ui.md "Shared parts"): a coach mark. The page is dimmed
 * except a ring round the target, found by its guide anchor (`data-guide-id="header.search"`, the same
 * attribute the guide player and the Sidekick use); a card with the words sits beside it on the side that
 * has room. A null or missing anchor draws nothing and says so through `onMissing`, so the tour can show
 * the slide without a ring. Keyboard: focus moves into the card, Tab stays inside it, Escape closes, focus
 * goes back to where it was; the card is a labelled dialog. It follows the target on scroll and resize,
 * scrolls it into view first, and under reduced motion nothing moves. The words come from the caller.
 */
export const SPOTLIGHT_ATTRIBUTE = "data-guide-id";
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Spotlight({
  anchor,
  open,
  onClose,
  onMissing,
  title,
  children,
  actions,
  attribute = SPOTLIGHT_ATTRIBUTE,
  prefer,
  padding = 6,
  className,
}: {
  /** The guide anchor id of the target (a null anchor = no ring). */
  anchor: string | null | undefined;
  open: boolean;
  /** Escape, and the card's own close. */
  onClose: () => void;
  /** Called once when `anchor` is set but no element has it. */
  onMissing?: () => void;
  /** The card's heading: also its accessible name. */
  title: ReactNode;
  children?: ReactNode;
  /** The card's buttons (Next, Skip): the caller's words. */
  actions?: ReactNode;
  attribute?: string;
  prefer?: Placement;
  padding?: number;
  className?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = `spotlight-${useId()}`;
  const [ring, setRing] = useState<Rect | null>(null);
  const [pos, setPos] = useState<{ placement: Placement; x: number; y: number } | null>(null);
  const missingTold = useRef(false);

  const find = useCallback((): HTMLElement | null => {
    if (!anchor || typeof document === "undefined") return null;
    return document.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(anchor)}"]`);
  }, [anchor, attribute]);

  const measure = useCallback(() => {
    const el = find();
    if (!el) {
      setRing(null);
      return;
    }
    const b = el.getBoundingClientRect();
    const viewport = { w: window.innerWidth, h: window.innerHeight };
    const r = ringRect({ x: b.x, y: b.y, w: b.width, h: b.height }, padding, viewport);
    setRing(r);
    const card = cardRef.current;
    if (card)
      setPos(
        placeCard(r, { w: card.offsetWidth, h: card.offsetHeight }, viewport, {
          rtl: getComputedStyle(document.documentElement).direction === "rtl",
          prefer,
        }),
      );
  }, [find, padding, prefer]);

  // Scroll the target into view once, then measure; follow scroll and resize while open.
  useLayoutEffect(() => {
    if (!open) return;
    const el = find();
    if (!el) {
      if (anchor && !missingTold.current) {
        missingTold.current = true;
        onMissing?.();
      }
      setRing(null);
      return;
    }
    missingTold.current = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: reduced ? "auto" : "smooth",
    });
    measure();
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
    };
  }, [open, anchor, find, measure, onMissing]);

  // Focus: into the card on open, back where it was on close.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const card = cardRef.current;
    const first = card?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? card)?.focus();
    return () => before?.focus?.();
  }, [open]);

  if (!open || !ring) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const stops = [...(cardRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    if (stops.length === 0) {
      e.preventDefault();
      return;
    }
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = trapTarget(stops.length, at, e.shiftKey);
    e.preventDefault();
    stops[next]?.focus();
  };

  return (
    <div className={["spotlight", className].filter(Boolean).join(" ")} onKeyDown={onKeyDown}>
      <div
        aria-hidden
        className="spotlight__ring"
        style={{
          insetInlineStart: ring.x,
          insetBlockStart: ring.y,
          inlineSize: ring.w,
          blockSize: ring.h,
        }}
      />
      <div
        aria-labelledby={titleId}
        aria-modal="true"
        className="spotlight__card"
        data-placement={pos?.placement ?? "below"}
        ref={cardRef}
        role="dialog"
        // rtl-physical: the card is placed in viewport pixels measured from the left edge
        style={pos ? { left: pos.x, top: pos.y } : { visibility: "hidden" }}
        tabIndex={-1}
      >
        <h2 className="spotlight__title" id={titleId}>
          {title}
        </h2>
        {children ? <div className="spotlight__body">{children}</div> : null}
        {actions ? <div className="spotlight__actions">{actions}</div> : null}
      </div>
    </div>
  );
}
