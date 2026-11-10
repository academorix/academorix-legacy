import { CircleInfo } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

import { useOpenPageHelp } from "./page-help";
import { fieldHelpKey, type FieldHelpRef } from "./registry";

/*
 * FieldHelp — a small ⓘ beside a field label (or a flow step title) that opens a popover
 * with 1–3 sentences from `help.field.<flow>.<field>`, and an optional "Learn more" that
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
  const [isOpen, setOpen] = useState(false);
  const text = t.dynamic(fieldHelpKey(help), "");
  if (!text) return null;
  const learnMore = help.learnMore && openPage ? help.learnMore : null;
  return (
    <Popover isOpen={isOpen} onOpenChange={setOpen}>
      <Button
        isIconOnly
        aria-label={t("help.field.open", { field: label })}
        className={clsx("size-6 min-w-6 shrink-0 text-muted", className)}
        data-testid="field-help-button"
        size="sm"
        variant="ghost"
      >
        <CircleInfo aria-hidden className="size-3.5" />
      </Button>
      <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="top">
        <Popover.Dialog aria-label={label}>
          <Popover.Heading className="type-label">{label}</Popover.Heading>
          <p className="type-small mt-1 text-muted">{text}</p>
          {learnMore ? (
            <Button
              className="mt-2 -ms-2"
              size="sm"
              variant="ghost"
              onPress={() => {
                setOpen(false);
                openPage!(learnMore);
              }}
            >
              {t("help.field.learnMore")}
            </Button>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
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
 * Puts a small control (an ⓘ) inline after the label of the field it wraps. The label is the
 * wrapped field's first `<label>` (or an element marked `data-field-label`).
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
    const el = box?.querySelector("label, [data-field-label]");
    if (!on || !box || !el) return;
    const place = () => {
      const b = box.getBoundingClientRect();
      const l = el.getBoundingClientRect();
      if (getComputedStyle(el).position === "absolute" || l.width === 0)
        return setPos({ top: -2, start: null });
      const rtl = getComputedStyle(box).direction === "rtl";
      const end = rtl ? b.right - l.left : l.right - b.left;
      const line = Math.min(l.height, 20);
      setPos({ top: l.top - b.top + (line - 24) / 2, start: end + 2 });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(box);
    ro.observe(el);
    return () => ro.disconnect();
  }, [on]);
  if (!adornment) return children;
  return (
    <div
      ref={root}
      className="relative [&_[data-field-label]]:w-fit [&_[data-field-label]]:max-w-[calc(100%-1.75rem)] [&_label]:w-fit [&_label]:max-w-[calc(100%-1.75rem)]"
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
