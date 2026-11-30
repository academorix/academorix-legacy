import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@/components/i18n/i18n";

import { findAnchor } from "../guide-anchor";

/*
 * "Show me where" (ADR 0037 `spotlight`; the guide player's spotlight too): a ring around the
 * control and a "Press here" tag. It never presses anything and never takes focus: the overlay
 * lets every pointer event through, and the person presses the control themself. It follows the
 * control while the page scrolls or resizes and goes away on the next press, Escape or after a
 * while. The ring is brand (accent) with a solid outline, and the tag carries words, so colour is
 * never the only signal. Under reduced motion it doesn't pulse.
 */

const SHOW_MS = 9000;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const boxOf = (el: HTMLElement): Box => {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};

export function SpotlightRing({
  box,
  label,
  reducedMotion,
  pressHere = true,
}: {
  box: Box;
  label: string;
  reducedMotion: boolean;
  pressHere?: boolean;
}) {
  const { t } = useI18n();
  const pad = 6;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[70]">
      <div
        className={`absolute rounded-surface outline outline-2 outline-offset-2 outline-accent ${
          reducedMotion ? "" : "motion-safe:animate-pulse"
        }`}
        style={{
          top: box.top - pad,
          left: box.left - pad,
          width: box.width + pad * 2,
          height: box.height + pad * 2,
          boxShadow: "0 0 0 9999px color-mix(in oklab, var(--color-background) 45%, transparent)",
        }}
      />
      {pressHere ? (
        <span
          className="absolute rounded-control bg-accent px-2.5 py-1 type-small font-semibold text-accent-foreground shadow-overlay"
          // rtl-physical: viewport coordinates from getBoundingClientRect (RTL handled in the maths)
          style={{ top: box.top + box.height + pad + 6, left: box.left }}
        >
          {label
            ? t("console.assistant.ui.pressHereOn", { control: label })
            : t("console.assistant.ui.pressHere")}
        </span>
      ) : null}
    </div>
  );
}

export function UiSpotlight({
  anchor,
  label,
  reducedMotion,
  onDone,
}: {
  anchor: string;
  label: string;
  reducedMotion: boolean;
  onDone: () => void;
}) {
  const [box, setBox] = useState<Box | null>(() => {
    const el = findAnchor(anchor);
    return el ? boxOf(el) : null;
  });

  useEffect(() => {
    const update = () => {
      const el = findAnchor(anchor);
      setBox(el ? boxOf(el) : null);
    };
    const end = () => onDone();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
    };
    const timer = window.setTimeout(end, SHOW_MS);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    // The person's own press (on the control or anywhere else) ends it; it never presses for them.
    window.addEventListener("pointerdown", end, true);
    window.addEventListener("keydown", key);
    const raf = window.requestAnimationFrame(update);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      window.removeEventListener("pointerdown", end, true);
      window.removeEventListener("keydown", key);
    };
  }, [anchor, onDone]);

  if (!box || typeof document === "undefined") return null;
  return createPortal(
    <SpotlightRing box={box} label={label} reducedMotion={reducedMotion} />,
    document.body,
  );
}
