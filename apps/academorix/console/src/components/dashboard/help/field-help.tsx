import { clsx } from "clsx";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useDeferredCatalog, useI18n } from "@/components/i18n/i18n";

import { InlineHelp } from "#components/platform/inline-help";
import { useOpenPageHelp } from "./page-help";
import { fieldHelpKey, type FieldHelpRef } from "./registry";

/*
 * FieldHelp — a small ⓘ beside a field label (or a flow step title) that opens a popover
 * with the sentences from `help.field.<flow>.<field>` as "what it is", and an optional "Learn more" that
 * opens the page help drawer at the right tab and item. Fields opt in declaratively with
 * `help: fieldHelp(…)` on their FormField / FlowStep definition.
 */
export function FieldHelp({
  help,
  label,
  className,
}: {
  help: FieldHelpRef;
  /** The field's visible label — names the button ("Help: Age cut-off") and the popover. */
  label: string;
  className?: string;
}) {
  const { t } = useI18n();
  const openPage = useOpenPageHelp();
  // The help copy is its own chunk: no text (so no ⓘ) until it has arrived.
  useDeferredCatalog("help");
  const text = t.dynamic(fieldHelpKey(help), "");
  if (!text) return null;
  const learnMore = help.learnMore && openPage ? help.learnMore : null;
  return (
    <InlineHelp
      buttonName={t("platform.help.aboutField")}
      className={className}
      label={label}
      learnMore={learnMore ? { onPress: () => openPage!(learnMore) } : undefined}
      testId="field-help-button"
      whatItIs={text}
    />
  );
}

/**
 * Wraps a rendered field so its help button sits inline, right after the label text (backlog
 * E2). The label itself is rendered by the shared field control, so the button is placed over
 * the label row at the label's measured end (logical side, so it follows RTL) and re-placed
 * when the label or the field resizes. A hidden label (a field whose label is screen-reader
 * only) puts the button at the end of the row instead.
 */
export function WithFieldHelp({
  help,
  label,
  children,
}: {
  help?: FieldHelpRef;
  label: string;
  children: ReactNode;
}) {
  if (!help) return children;
  return (
    <LabelAdornment adornment={<FieldHelp help={help} label={label} />}>{children}</LabelAdornment>
  );
}

/**
 * A field's label: an element marked `data-field-label`, HeroUI's label slot (a `<span>` on the
 * pickers, which are Autocompletes since bd23613c5) or a `<label>`.
 */
const LABELS = "[data-field-label], [data-slot='label'], label";

/**
 * Puts a small control (an ⓘ) inline after the label of the field it wraps. The label is the
 * wrapped field's first visible label (`LABELS`).
 */
export function LabelAdornment({
  adornment,
  children,
}: {
  adornment: ReactNode;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; start: number | null } | null>(null);
  const on = Boolean(adornment);
  useLayoutEffect(() => {
    const box = root.current;
    if (!on || !box) return;
    // The field's visible label. A picker renders React Aria's hidden native select element with its
    // own <label> in a visually hidden, fixed-position container, before its visible label (a
    // `<span>`); measuring that one put the ⓘ hundreds of pixels outside the row in RTL, and
    // the page scrolled sideways on a phone. Skip labels not laid out inside the field's box.
    // A row that marks its label text (`data-field-label`) is measured by that text first: a
    // settings switch row is itself one <label> as wide as the row (ACA-2371).
    const labelOf = (b: DOMRect) =>
      [
        ...box.querySelectorAll<HTMLElement>("[data-field-label]"),
        ...box.querySelectorAll<HTMLElement>(LABELS),
      ].find((x) => {
        if (x.closest("[data-testid='hidden-select-container']")) return false;
        const r = x.getBoundingClientRect();
        return r.width > 0 && r.left >= b.left - 1 && r.right <= b.right + 1;
      }) ?? null;
    if (!box.querySelector(LABELS)) return;
    const place = () => {
      const b = box.getBoundingClientRect();
      const el = labelOf(b);
      if (!el || getComputedStyle(el).position === "absolute")
        return setPos({ top: -2, start: null });
      const l = el.getBoundingClientRect();
      const rtl = getComputedStyle(box).direction === "rtl";
      const end = rtl ? b.right - l.left : l.right - b.left;
      const line = Math.min(l.height, 20);
      // Never past the row's end, whatever was measured (the button is 24px wide).
      const start = Math.max(0, Math.min(end + 2, b.width - 24));
      setPos({ top: l.top - b.top + (line - 24) / 2, start });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(box);
    const label = labelOf(box.getBoundingClientRect());
    if (label) ro.observe(label);
    return () => ro.disconnect();
  }, [on]);
  if (!adornment) return children;
  return (
    <div
      ref={root}
      className="relative [&_[data-field-label]]:w-fit [&_[data-field-label]]:max-w-[calc(100%-1.75rem)] [&_[data-slot=label]]:w-fit [&_[data-slot=label]]:max-w-[calc(100%-1.75rem)] [&_label:not([data-slot=switch-content])]:w-fit [&_label:not([data-slot=switch-content])]:max-w-[calc(100%-1.75rem)]"
    >
      {children}
      <div
        className={clsx("absolute", pos ? null : "invisible", pos?.start === null && "end-0")}
        style={
          pos
            ? { top: pos.top, ...(pos.start === null ? {} : { insetInlineStart: pos.start }) }
            : { top: 0, insetInlineStart: 0 }
        }
      >
        {adornment}
      </div>
    </div>
  );
}
