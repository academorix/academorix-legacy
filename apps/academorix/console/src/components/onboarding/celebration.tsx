import { CircleCheckFill } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { clsx } from "clsx";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { SpotIllustration } from "@/components/dashboard/spot-illustration";
import { useI18n } from "@/components/i18n/i18n";

import { burstSeenKey, confettiPieces, shouldBurst, SPEED_BAR_CLIP } from "./celebration-model";

/*
 * The end of a journey (spec 045 glossary "Celebration", apps/academorix/docs/src/internal/standards/ui.md 5c): a lead (the
 * academy's logo and name), the brand kit's pennant, a summary of what was set and the way on. One
 * confetti burst when the run completed in this session (`burst`), never on a revisit; reduced
 * motion shows the pennant still with a static tick. Focus lands on the title, like every step.
 *
 * `compact` (the personal finish page, ACA-2627, ui.md 5c): one centred column, the one primary
 * right under the title, then the compact "What's ready" list and the rest, all centred.
 */

const TONE: Record<string, string> = {
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  foreground: "bg-foreground",
};

const PIECES = confettiPieces();

function readSeen(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function markSeen(key: string) {
  try {
    window.sessionStorage.setItem(key, "1");
  } catch {
    /* without storage the burst can only repeat on a remount; the state below stops a re-render */
  }
}

/**
 * One throw of brand-coloured speed bars from the top centre (ACA-2333: the Academorix slash, not
 * generic confetti); decorative, removes itself.
 */
function Confetti({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const h = setTimeout(onDone, 2200);
    return () => clearTimeout(h);
  }, [onDone]);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 h-full overflow-hidden"
      data-testid="onboarding-confetti"
    >
      <div className="absolute start-1/2 top-0 size-0">
        {PIECES.map((p, i) => (
          <motion.span
            key={i}
            animate={{
              x: p.dx * 8,
              y: p.fall + 120,
              rotate: p.spin,
              opacity: [1, 1, 0],
            }}
            className={clsx("absolute block h-5 w-2", TONE[p.tone])}
            data-piece="speed-bar"
            initial={{ x: 0, y: -10, rotate: 0, opacity: 1 }}
            style={{ clipPath: SPEED_BAR_CLIP }}
            transition={{ duration: 1.8, delay: p.delay, ease: "easeOut", times: [0, 0.7, 1] }}
          />
        ))}
      </div>
    </div>
  );
}

export function Celebration({
  title,
  subtitle,
  lead,
  children,
  primary,
  secondary,
  burst,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  /** Leads the page: the academy's logo and name with the small "by Academorix" lockup. */
  lead?: ReactNode;
  children?: ReactNode;
  primary?: { label: string; onPress: () => void };
  secondary?: { label: string; onPress: () => void };
  /**
   * The run completed in this session, keyed by run id so it throws once. Omit (or false) on a
   * revisit: nothing is thrown.
   */
  burst?: { fresh: boolean; runId: string | null };
  /** One narrow centred column with the primary under the title. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const reduce = useReducedMotion() ?? false;
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const key = burst?.runId ? burstSeenKey(burst.runId) : null;
  // Decided once on mount, so a re-render never throws a second burst.
  const [play, setPlay] = useState(() =>
    shouldBurst({
      fresh: burst?.fresh ?? false,
      seen: key ? readSeen(key) : false,
      reducedMotion: reduce,
    }),
  );
  useEffect(() => {
    if (play && key) markSeen(key);
  }, [play, key]);
  const actions =
    primary || secondary ? (
      <div className="flex flex-wrap justify-center gap-2">
        {secondary ? (
          <Button variant="secondary" onPress={secondary.onPress}>
            {secondary.label}
          </Button>
        ) : null}
        {primary ? <Button onPress={primary.onPress}>{primary.label}</Button> : null}
      </div>
    ) : null;
  return (
    <div className="w-full px-4 py-8 sm:py-12">
      <Card
        className={clsx(
          "relative mx-auto space-y-6 overflow-hidden p-6 text-center sm:p-8",
          compact ? "max-w-xl" : "max-w-5xl",
        )}
        data-testid="onboarding-celebration"
      >
        {play ? <Confetti onDone={() => setPlay(false)} /> : null}
        {lead ? <div className="flex justify-center">{lead}</div> : null}
        <motion.div
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className={clsx("mx-auto", compact ? "max-w-[160px]" : "max-w-[200px]")}
          initial={reduce ? false : { opacity: 0, scale: 0.9, y: 8 }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 22 }}
        >
          <SpotIllustration name="pennant-win" />
        </motion.div>
        <div className="space-y-2">
          <h1
            ref={titleRef}
            className="type-h2 inline-flex items-center justify-center gap-2 outline-none"
            tabIndex={-1}
          >
            {reduce ? (
              <CircleCheckFill
                aria-label={t("console.onb.finish.doneMark")}
                className="size-6 shrink-0 text-success"
                role="img"
              />
            ) : null}
            {title}
          </h1>
          {subtitle ? <p className="type-small mx-auto max-w-md text-muted">{subtitle}</p> : null}
        </div>
        {compact ? actions : null}
        {children ? (
          <div className={clsx("mx-auto", compact ? "max-w-md" : "max-w-2xl text-start")}>
            {children}
          </div>
        ) : null}
        {compact ? null : actions}
      </Card>
    </div>
  );
}
