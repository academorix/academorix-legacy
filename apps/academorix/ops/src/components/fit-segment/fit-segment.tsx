import { Segment } from "@heroui-pro/react/segment";
import { cn as clsx } from "@heroui/styles";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import { segmentFits } from "@/functions/segment-fit.function";

import { Picker } from "../picker/picker";

/*
 * FitSegment — the one single-choice view switch (apps/academorix/help/src/internal/standards/ui.md L21): the library's Segment,
 * equal parts at phone width while every label fits uncut; when one would be cut (or the switch is
 * wider than its row) the same options, label and onChange become Ops' searchable Picker. Never a
 * sideways scroll, never a cut label. A hidden probe measures the labels' natural widths.
 *
 * Two to four options only (ui.md "One Picker, chosen by case"): five or more are always the Picker.
 * Medium by default (L16, one control height): the group is 36 px, the height of a search box, a
 * Picker trigger and a default button beside it, and of the Picker it falls back to.
 */

export interface FitSegmentOption<T extends string> {
  id: T;
  label: ReactNode;
  /** Accessible name and Select text when `label` is not plain text. */
  textValue?: string;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  isDisabled?: boolean;
}

const PHONE = "(max-width: 639px)";

/** ui.md: segments are two to four options; more is a Picker. */
export const MAX_SEGMENTS = 4;

/** The probe measures a label as the item draws it at that size (segment.css item padding and type). */
const PROBE = { sm: "px-2.5 text-xs", md: "px-4 text-sm", lg: "px-5 text-sm" } as const;

export interface FitSegmentProps<T extends string> {
  options: readonly FitSegmentOption<T>[];
  ariaLabel: string;
  value?: T | null;
  defaultValue?: T;
  onChange?: (v: T) => void;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Stretch to the container. */
  fullWidth?: boolean;
}

export function FitSegment<T extends string>({
  options,
  ariaLabel,
  value,
  defaultValue,
  onChange,
  size = "md",
  className,
  fullWidth,
}: FitSegmentProps<T>) {
  const wrap = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(true);
  const [phone, setPhone] = useState(false);

  useLayoutEffect(() => {
    const el = wrap.current;
    const host = el?.parentElement;
    const p = probe.current;
    if (!el || !host || !p) return;
    const mq = window.matchMedia(PHONE);
    const measure = () => {
      const widths = [...p.children].map((c) => (c as HTMLElement).offsetWidth);
      setPhone(mq.matches);
      setFits(
        segmentFits({ widths, available: host.clientWidth, equalParts: mq.matches || !!fullWidth }),
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    ro.observe(p);
    for (const c of p.children) ro.observe(c);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", measure);
    };
  }, [fullWidth]);

  const stretch = fullWidth || phone;
  const asSegment = fits && options.length <= MAX_SEGMENTS;
  const selected = value === undefined ? undefined : value;
  const textOf = (o: FitSegmentOption<T>) =>
    o.textValue ?? (typeof o.label === "string" ? o.label : o.id);

  return (
    <div
      className={clsx(
        "relative max-w-full min-w-0",
        stretch && "w-full",
        !asSegment && "w-full sm:w-56",
      )}
      ref={wrap}
    >
      <div
        aria-hidden
        className="pointer-events-none invisible absolute start-0 top-0 flex h-0 overflow-hidden whitespace-nowrap"
        ref={probe}
      >
        {options.map((o) => (
          <span
            key={o.id}
            className={clsx("inline-flex shrink-0 items-center gap-1.5", PROBE[size])}
          >
            {o.icon ? <span className="size-3.5" /> : null}
            {o.label}
          </span>
        ))}
      </div>
      {asSegment ? (
        <Segment
          aria-label={ariaLabel}
          className={clsx("max-w-full", stretch && "w-full", className)}
          defaultSelectedKey={selected === undefined ? (defaultValue ?? options[0]?.id) : undefined}
          selectedKey={selected === undefined ? undefined : (selected ?? "")}
          size={size}
          onSelectionChange={(k) => onChange?.(String(k) as T)}
        >
          {options.map((o) => (
            <Segment.Item
              key={o.id}
              aria-label={o.textValue}
              className={clsx("whitespace-nowrap", stretch && "min-w-0 flex-1 basis-0")}
              id={o.id}
              isDisabled={o.isDisabled}
            >
              {o.icon ? <o.icon aria-hidden className="size-3.5 shrink-0" /> : null}
              {o.label}
            </Segment.Item>
          ))}
        </Segment>
      ) : (
        // Ops' one searchable picker (check-pickers): the same options, label and onChange.
        <Picker
          hideLabel
          className="w-full"
          label={ariaLabel ?? ""}
          options={options.map((o) => ({ id: o.id, label: textOf(o) }))}
          value={selected ?? defaultValue ?? options[0]?.id ?? null}
          onChange={(id) => {
            if (id !== null && id !== selected) onChange?.(id as T);
          }}
        />
      )}
    </div>
  );
}
