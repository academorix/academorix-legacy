"use client";

/**
 * A single-choice view switch at phone width (ui.md "Phone width: no floating menus", rule L21): where
 * a row of tabs would scroll sideways or cut a label, the same options are one control, the picker
 * rule's list: a 44 px trigger with the field look showing the chosen option, opening a bottom sheet
 * with the library's `ListBox` (the check at the end of the row, the heading, a close button). Short
 * lists only, so no search field. It is drawn next to the tabs and shown only below 768 px by CSS
 * (`md:hidden`), so the server's page and the first paint are already right on a phone and nothing
 * swaps after hydration; the tabs hide there (`PHONE_HIDE`). Escape, the close button and a press
 * outside close the sheet, and focus returns to the trigger.
 */
import { ChevronDown } from "@gravity-ui/icons";
import { Button, Drawer, ListBox } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useState } from "react";

/** The class for the tab list's container: the tabs give way to the picker below 768 px. */
export const PHONE_HIDE = "max-md:hidden";

export function PhoneSwitch({
  label,
  closeLabel,
  options,
  value,
  onChange,
  onOpen,
}: {
  /** The group's name ("Choose a sport"): the sheet's heading and the list's name. */
  label: string;
  /** Accessible name of the sheet's close button ("Close"). */
  closeLabel: string;
  options: readonly { key: string; label: string }[];
  value: string | undefined;
  onChange: (key: string) => void;
  /** The visitor opened the sheet (a looped demo stops for good here, before the sheet shows). */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const chosen = options.find((o) => o.key === value);
  return (
    <div className="flex min-w-0 flex-col md:hidden">
      <Button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${label}: ${chosen?.label ?? ""}`}
        className="min-h-11 w-full justify-between font-semibold"
        variant="secondary"
        onPress={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        <span className="min-w-0 truncate">{chosen?.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </Button>
      <Drawer.Backdrop isOpen={open} variant="blur" onOpenChange={setOpen}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog aria-labelledby={headingId} className="flex max-h-[85dvh] flex-col">
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label={closeLabel} />
            <Drawer.Header>
              <Drawer.Heading className="ld-h4 font-semibold" id={headingId}>
                {label}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="min-h-0 flex-1 overflow-y-auto p-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              <ListBox
                aria-labelledby={headingId}
                disallowEmptySelection
                selectedKeys={new Set([value ?? ""])}
                selectionMode="single"
                onSelectionChange={(keys) => {
                  const key = keys === "all" ? undefined : [...keys][0];
                  setOpen(false);
                  if (key !== undefined && String(key) !== value) onChange(String(key));
                }}
              >
                {options.map((o) => (
                  <ListBox.Item
                    key={o.key}
                    className="min-h-11"
                    id={o.key}
                    textValue={o.label}
                    // The chosen row is no change, so the list reports no selection: pressing it
                    // still confirms and closes the sheet.
                    onPress={() => {
                      if (o.key === value) setOpen(false);
                    }}
                  >
                    {({ isSelected }) => (
                      <>
                        <span className={cn("min-w-0 flex-1", !isSelected && "font-normal")}>
                          {o.label}
                        </span>
                        <ListBox.ItemIndicator />
                      </>
                    )}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </div>
  );
}
