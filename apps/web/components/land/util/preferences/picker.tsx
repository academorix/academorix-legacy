"use client";

import { Drawer, Label, ListBox, Select } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useState, type Key, type ReactNode } from "react";

import { useSiteCopy } from "@/components/site/site-copy";
import { CountryFlag, type CountryCode } from "../../kit/country-flag";
import { usePhone } from "./use-phone";

export interface PickerOption {
  id: string;
  /** A country flag (currencies). Languages have none: a language is shown in its own script. */
  flag?: CountryCode;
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
 * A preference picker (footer language and currency): a HeroUI `Select` (a React Aria listbox
 * popover, so it is keyboard- and screen-reader-accessible) with the library's own trigger, panel and
 * rows (flag, label, and the library's check at the end of the chosen row).
 * The panel prefers to open upward: the pickers sit at the bottom of the page and of the mobile
 * menu; React Aria flips it when there is no room. At phone width (below 768 px) nothing floats:
 * the same rows open as a bottom sheet (the kit's drawer: native dim, handle, close button, safe-area
 * padding, focus trap and return, Escape, scroll lock, no slide under reduced motion).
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
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const { land } = useSiteCopy().settings;
  // The row is the library's own (corner, tint, hover and the check come from the library and the shared
  // layer); only the phone sheet keeps a 44 px touch target.
  const row = (o: PickerOption) => (
    <>
      {o.flag ? <CountryFlag code={o.flag} size="md" /> : null}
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
      <ListBox.ItemIndicator />
    </>
  );
  return (
    <>
      <Select
        aria-label={label}
        className={cn("w-auto", className)}
        isOpen={open && !phone}
        onOpenChange={setOpen}
        selectedKey={current?.id ?? null}
        onSelectionChange={(key: Key | null) => {
          if (key !== null && String(key) !== selected) onSelect(String(key));
        }}
      >
        <Label className="sr-only">{label}</Label>
        {/* The library's own trigger; on a phone it is a 44 px touch target (5g.10), 36 px from 768 px up. */}
        <Select.Trigger className="max-md:min-h-11" id={id}>
          <Select.Value className="flex items-center gap-2 text-sm">
            {() =>
              current ? (
                <>
                  {current.flag ? <CountryFlag code={current.flag} size="md" /> : null}
                  <span lang={current.lang}>
                    {triggerText ? triggerText(current) : current.label}
                  </span>
                </>
              ) : null
            }
          </Select.Value>
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover
          className={cn("w-72 max-w-[calc(100vw-2rem)]", popoverClassName)}
          // A select opens below its field (4px) and flips above near the bottom of the screen.
          offset={4}
          placement="bottom start"
        >
          <p
            aria-hidden
            className="type-label border-b border-separator px-4 pt-3.5 pb-3 text-muted"
          >
            {label}
          </p>
          <ListBox>
            {options.map((o) => (
              <ListBox.Item key={o.id} id={o.id} textValue={o.textValue}>
                {row(o)}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
      <Drawer.Backdrop isOpen={open && phone} onOpenChange={setOpen}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog aria-labelledby={headingId} className="flex max-h-[85dvh] flex-col">
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label={land.pbar.close} />
            <Drawer.Header>
              <Drawer.Heading className="ld-h4 font-semibold" id={headingId}>
                {label}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="min-h-0 flex-1 overflow-y-auto p-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              <ListBox
                aria-labelledby={headingId}
                disallowEmptySelection
                selectedKeys={new Set([current?.id ?? ""])}
                selectionMode="single"
                onSelectionChange={(keys) => {
                  const key = keys === "all" ? null : [...keys][0];
                  setOpen(false);
                  if (key !== null && key !== undefined && String(key) !== selected) {
                    onSelect(String(key));
                  }
                }}
              >
                {options.map((o) => (
                  <ListBox.Item
                    key={o.id}
                    className="min-h-11"
                    id={o.id}
                    textValue={o.textValue}
                    // The chosen row is not a change, so the list reports no selection: pressing it
                    // still confirms and closes the sheet (follow-ups 24 and 40).
                    onPress={() => {
                      if (o.id === current?.id) setOpen(false);
                    }}
                  >
                    {row(o)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </>
  );
}
