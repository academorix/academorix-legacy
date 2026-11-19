import { ChevronDown } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Label, ListBox, Select } from "@heroui/react";
import { cn as clsx } from "@heroui/styles";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type Key,
  type ReactNode,
  type SVGProps,
} from "react";

import { segmentFits } from "@/lib/segment-fit";

/*
 * FitSegment — the one single-choice view switch (docs/standards/ui.md L21): the library's Segment,
 * equal parts at phone width while every label fits uncut; when one would be cut (or the switch is
 * wider than its row) the same options, label and onChange become the library's Select. Never a
 * sideways scroll, never a cut label. A hidden probe measures the labels' natural widths.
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
  size = "sm",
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
  const selected = value === undefined ? undefined : value;
  const textOf = (o: FitSegmentOption<T>) =>
    o.textValue ?? (typeof o.label === "string" ? o.label : o.id);

  return (
    <div className={clsx("relative max-w-full min-w-0", stretch && "w-full")} ref={wrap}>
      <div
        aria-hidden
        className="pointer-events-none invisible absolute start-0 top-0 flex h-0 overflow-hidden whitespace-nowrap"
        ref={probe}
      >
        {options.map((o) => (
          <span key={o.id} className="inline-flex shrink-0 items-center gap-1.5 px-3 text-sm">
            {o.icon ? <span className="size-3.5" /> : null}
            {o.label}
          </span>
        ))}
      </div>
      {fits ? (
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
        <Select
          aria-label={ariaLabel}
          className="w-full"
          selectedKey={selected ?? defaultValue ?? options[0]?.id ?? null}
          onSelectionChange={(k: Key | null) => {
            if (k !== null && String(k) !== selected) onChange?.(String(k) as T);
          }}
        >
          <Label className="sr-only">{ariaLabel}</Label>
          <Select.Trigger>
            <Select.Value />
            <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {options.map((o) => (
                <ListBox.Item key={o.id} id={o.id} isDisabled={o.isDisabled} textValue={textOf(o)}>
                  {o.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      )}
    </div>
  );
}
