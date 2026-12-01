import { aiEdgeMotion } from "@academorix/brand/ai-states";
import { Button, buttonVariants } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState, type AnimationEvent } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { AiMark } from "./ai-mark";
import { useAiReducedMotion } from "./ai-motion";

interface AiActionBase {
  /** What the action does, in words ("Draft session notes"). Spoken as "… with Academorix AI". */
  action: string;
  /**
   * The person has used this action (the caller knows: a draft exists, the answer was opened).
   * The edge then stays still: no sweep on hover or focus.
   */
  used?: boolean;
  /** A request from this action is running: the mark's bars streak. */
  working?: boolean;
  size?: "sm" | "md";
  /**
   * Mark only (a narrow tool rail, Coach Studio v2): the words move into the accessible name and
   * the tooltip; the edge and the mark stay.
   */
  compact?: boolean;
  /**
   * The keys that also press it (`aria-keyshortcuts`, "Meta+J Control+J"): the console only, a
   * phone has none.
   */
  keyshortcuts?: string;
  className?: string;
  "data-testid"?: string;
}

export type AiActionProps = AiActionBase &
  (
    | {
        onPress: () => void;
        isDisabled?: boolean;
        /** A toggle (it opens a panel): `aria-pressed` while that panel is open. */
        isPressed?: boolean;
        to?: undefined;
      }
    | { to: string; onPress?: undefined; isDisabled?: undefined; isPressed?: undefined }
  );

/** The control inside the edge: surface-coloured, never a fill, on the edge's inner radius. */
const FACE =
  "gap-2 rounded-(--radius) [--button-bg:var(--surface)] [--button-bg-hover:var(--surface-secondary)] [--button-bg-pressed:var(--surface-secondary)] [--button-fg:var(--foreground)]";

/** The mark alone: still a 44 px target on a phone (ui.md 5g.10), the bar's 36 px from 640 px. */
const COMPACT = "min-h-11 min-w-11 sm:min-h-9 sm:min-w-9";

/**
 * An AI action (apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI", point 3): the mark, the action in words and
 * a small "AI" tag, on a surface-coloured HeroUI Button (or a router link styled as one) inside the
 * 1.5 px AI edge (`.ai-edge` in `@academorix/brand/ai.css`). The console's one wrapper.
 *
 * - The accessible name says what it does and that AI does it ("Draft session notes with
 *   Academorix AI").
 * - One slanted highlight sweeps along the edge when it first appears and on hover or focus, then
 *   the edge is still. After use (`used`) it stays still.
 * - Reduced motion: `ai.css` drops the sweep and shows the edge in the full ink; the console-wide
 *   rule ends any animation at once, so the sweep state clears itself.
 * - It sits beside the one Volt action of the area, never replaces it, and sits on the page or a
 *   card, never on a nested surface.
 */
export function AiAction(props: AiActionProps) {
  const {
    action,
    used = false,
    working = false,
    size = "sm",
    compact = false,
    keyshortcuts,
    className,
  } = props;
  const t = useT();
  const buttonRef = useRef<HTMLButtonElement>(null);
  // React Aria's Button drops `aria-keyshortcuts` from its props: it goes on the element itself.
  useEffect(() => {
    const el = buttonRef.current;
    if (!el) return;
    if (keyshortcuts) el.setAttribute("aria-keyshortcuts", keyshortcuts);
    else el.removeAttribute("aria-keyshortcuts");
  }, [keyshortcuts]);
  const [sweep, setSweep] = useState(true);
  const reducedMotion = useAiReducedMotion();
  const sweeping = aiEdgeMotion({ used, reducedMotion, sweepPending: sweep }) === "sweep";
  const replay = () => {
    if (!used) setSweep(true);
  };
  const onAnimationEnd = (e: AnimationEvent<HTMLSpanElement>) => {
    // The mark's streak bubbles up too; only the edge's own sweep ends the sweep state.
    if (e.target === e.currentTarget) setSweep(false);
  };

  const label = t("console.ai.action", { action });
  const face = compact ? (
    <AiMark size={16} working={working} />
  ) : (
    <>
      <AiMark size={16} working={working} />
      <span className="min-w-0 truncate">{action}</span>
      <span className="type-caption font-semibold text-(--ai-ink)">{t("console.ai.tag")}</span>
    </>
  );

  return (
    <span
      className={clsx("ai-edge inline-flex w-fit max-w-full", className)}
      data-sweep={sweeping ? "" : undefined}
      data-used={used || undefined}
      onAnimationEnd={onAnimationEnd}
      onFocus={replay}
      onPointerEnter={replay}
    >
      {props.to !== undefined ? (
        <Link
          aria-keyshortcuts={keyshortcuts}
          aria-label={label}
          className={clsx(buttonVariants({ size, variant: "ghost" }), FACE, compact && COMPACT)}
          data-testid={props["data-testid"]}
          to={props.to}
        >
          {face}
        </Link>
      ) : (
        <Button
          ref={buttonRef}
          aria-busy={working || undefined}
          aria-label={label}
          aria-pressed={props.isPressed}
          className={clsx(FACE, compact && COMPACT)}
          data-testid={props["data-testid"]}
          isDisabled={props.isDisabled}
          isIconOnly={compact}
          size={size}
          variant="ghost"
          onPress={props.onPress}
        >
          {face}
        </Button>
      )}
    </span>
  );
}
