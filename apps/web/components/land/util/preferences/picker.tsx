"use client";

import { Check, ChevronDown } from "@gravity-ui/icons";
import { Label, ListBox, Select } from "@heroui/react";
import { cn } from "@heroui/styles";
import type { Key, ReactNode } from "react";

import { Flag, type FlagCode } from "./flag";

export interface PickerOption {
  id: string;
  /** A country flag (currencies). Languages have none: a language is shown in its own script. */
  flag?: FlagCode;
  /** Primary text, e.g. "العربية" or "AED". */
  label: string;
  /** Secondary text after the label, e.g. "UAE dirham". */
  detail?: string;
  /** BCP 47 language of `label` (a language's own name), so screen readers pronounce it. */
  lang?: string;
  /** A small mark after the label (a language's "Beta" chip). */
  chip?: ReactNode;
  /** Plain-text name for type-ahead and the accessible name of the row. */
  textValue: string;
}

/**
 * A preference picker (footer language and currency): a HeroUI `Select` — a React Aria listbox
 * popover, so it is keyboard- and screen-reader-accessible — dressed as a white rounded pill
 * (flag, label, chevron) that opens a panel of flag rows with a check on the selected one.
 * The panel prefers to open upward: the pickers sit at the bottom of the page and of the mobile
 * menu; React Aria flips it when there is no room.
 */
export function PreferencePicker({
  id,
  label,
  options,
  selected,
  onSelect,
  triggerText,
  className,
  popoverClassName,
}: {
  id?: string;
  /** Accessible name of the picker and the panel's heading. */
  label: string;
  options: readonly PickerOption[];
  selected: string;
  onSelect: (id: string) => void;
  /** What the pill shows for the selected option; defaults to its label. */
  triggerText?: (option: PickerOption) => ReactNode;
  className?: string;
  /** E.g. `dark` inside the (always dark) mobile menu: the panel is portalled to `<body>`. */
  popoverClassName?: string;
}) {
  const current = options.find((o) => o.id === selected) ?? options[0];
  return (
    <Select
      aria-label={label}
      className={cn("w-auto", className)}
      selectedKey={current?.id ?? null}
      onSelectionChange={(key: Key | null) => {
        if (key !== null && String(key) !== selected) onSelect(String(key));
      }}
    >
      <Label className="sr-only">{label}</Label>
      <Select.Trigger
        className={cn(
          "h-11 min-h-11 items-center gap-2 rounded-(--radius) border border-field-border bg-field-background py-0 ps-3 pe-2.5 text-sm font-semibold text-foreground md:h-9 md:min-h-9",
          "hover:border-foreground/25 data-[hovered=true]:bg-surface",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus",
        )}
        id={id}
      >
        <Select.Value className="flex items-center gap-2 text-sm">
          {() =>
            current ? (
              <>
                {current.flag ? <Flag code={current.flag} /> : null}
                <span lang={current.lang}>
                  {triggerText ? triggerText(current) : current.label}
                </span>
              </>
            ) : null
          }
        </Select.Value>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
      </Select.Trigger>
      <Select.Popover
        className={cn(
          "w-72 max-w-[calc(100vw-2rem)] rounded-(--radius-lg) bg-overlay p-0 text-foreground shadow-(--overlay-shadow)",
          popoverClassName,
        )}
        // A select opens below its field (4px) and flips above near the bottom of the screen.
        offset={4}
        placement="bottom start"
      >
        <p aria-hidden className="type-label border-b border-separator px-4 pt-3.5 pb-3 text-muted">
          {label}
        </p>
        {/* Stacked items never touch: 4px gap, 6px panel padding, each row its own corners. */}
        <ListBox className="flex flex-col gap-1 p-1.5 [&>*+*]:mt-0">
          {options.map((o) => (
            <ListBox.Item
              key={o.id}
              className={cn(
                // Labels start-aligned, the check at the end of the row (mirrors in right-to-left).
                "min-h-11 justify-start gap-3 rounded-(--radius) px-3 py-2 text-start",
                // Selected carries its mark (tint + check); hovered only the lighter surface.
                "data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold data-[selected=true]:text-accent-soft-foreground",
              )}
              id={o.id}
              textValue={o.textValue}
            >
              {({ isSelected }) => (
                <>
                  {o.flag ? <Flag code={o.flag} /> : null}
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-sm">
                    <span lang={o.lang}>{o.label}</span>
                    {o.chip ? <span className="ms-auto ps-3">{o.chip}</span> : null}
                    {o.detail ? (
                      <>
                        <span aria-hidden className="text-muted">
                          ·
                        </span>
                        <span className="truncate font-normal text-muted">{o.detail}</span>
                      </>
                    ) : null}
                  </span>
                  {isSelected ? (
                    <Check aria-hidden className="ms-auto size-4 shrink-0 text-mark" />
                  ) : null}
                </>
              )}
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
