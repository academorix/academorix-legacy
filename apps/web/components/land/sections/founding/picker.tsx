"use client";

/**
 * The application's one-from-a-list fields (country, athletes today, what the academy uses today),
 * by the picker rule (docs/standards/ui.md, "Choosing a value: one picker, chosen by case"): a
 * HeroUI `Select` for a short list (the popover, the focus, the arrow keys, Escape and the check at
 * the end of the chosen row are the library's). On a phone the list opens as a BOTTOM SHEET, as the
 * standard requires ("On phones the picker opens as a bottom sheet"): the library's `Drawer` holding
 * the same `ListBox` (the check at the end of the row), the same pattern as the pricing currency picker.
 *
 * Every state is the library's: rest, hover, focus visible, open, selected, disabled while the
 * application is on its way, and invalid (danger edge, the message under the field, icon and words
 * on one line).
 */
import { ChevronDown, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Drawer, FieldError, Label, ListBox, Select } from "@heroui/react";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";

import type { LabeledOption } from "@/lib/marketing/content";

/** A field's message under it: the danger icon and the words on one line. */
export function FieldMessage({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <span
      className="flex items-start gap-1.5 text-[13px] leading-snug font-medium text-danger"
      id={id}
    >
      <TriangleExclamation aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </span>
  );
}

/** A label with its quieter "(optional)" after it. */
export function FieldLabel({ label, optional }: { label: string; optional?: string }) {
  return optional ? (
    <>
      {label} <span className="ld-opt">{optional}</span>
    </>
  ) : (
    label
  );
}

/** A shared label whose own trailing "(…)" (as "Phone (optional)" in Site settings) is drawn quieter. */
export function LabelText({ children }: { children: string }) {
  const m = /^(.*?)\s*(\([^()]+\))$/.exec(children);
  return m ? <FieldLabel label={m[1]!} optional={m[2]} /> : children;
}

const PHONE = "(max-width: 767.98px)";

function subscribePhone(fn: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}

/** True at phone width (the server and the first render assume a wider screen). */
function usePhone() {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

export function Picker({
  label,
  optional,
  placeholder,
  options,
  value,
  onChange,
  onBlur,
  error,
  isDisabled,
  field,
  closeLabel,
}: {
  label: string;
  /** "(optional)" after the label, for a field that may stay empty. */
  optional?: string;
  placeholder: string;
  options: readonly LabeledOption[];
  value: string | null;
  onChange: (v: string) => void;
  /** Called when the field loses focus (the field is checked then). */
  onBlur?: () => void;
  error?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
  /** The form's field key (`data-field`, where focus goes when it needs attention). */
  field: string;
  /** Accessible name of the sheet's close button on a phone ("Close"). */
  closeLabel: string;
}) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const errorId = useId();
  if (phone) {
    const chosen = options.find((o) => o.id === value)?.label;
    return (
      <div className="flex min-w-0 flex-col gap-1.5" data-field={field}>
        <span className="text-sm font-medium" id={labelId}>
          <FieldLabel label={label} optional={optional} />
        </span>
        <Button
          aria-describedby={error ? errorId : undefined}
          aria-invalid={error ? true : undefined}
          aria-labelledby={labelId}
          className={`w-full justify-between font-normal ${error ? "border border-danger" : ""}`}
          isDisabled={isDisabled}
          variant="secondary"
          onPress={() => setOpen(true)}
        >
          <span className={chosen ? "" : "text-muted"}>{chosen ?? placeholder}</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted" />
        </Button>
        {error ? <FieldMessage id={errorId}>{error}</FieldMessage> : null}
        <Drawer.Backdrop
          isOpen={open}
          variant="blur"
          onOpenChange={(o) => {
            setOpen(o);
            if (!o) onBlur?.();
          }}
        >
          <Drawer.Content placement="bottom">
            <Drawer.Dialog aria-labelledby={labelId} className="flex max-h-[85dvh] flex-col">
              <Drawer.Handle />
              <Drawer.CloseTrigger aria-label={closeLabel} />
              <Drawer.Header>
                <Drawer.Heading className="ld-h4 font-semibold">{label}</Drawer.Heading>
              </Drawer.Header>
              <Drawer.Body className="min-h-0 flex-1 overflow-y-auto p-0">
                <ListBox
                  aria-label={label}
                  selectedKeys={value ? [value] : []}
                  selectionMode="single"
                  onSelectionChange={(keys) => {
                    const k = keys === "all" ? undefined : [...keys][0];
                    if (k !== undefined) {
                      onChange(String(k));
                      setOpen(false);
                      onBlur?.();
                    }
                  }}
                >
                  {options.map((o) => (
                    <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                      {o.label}
                      <ListBox.ItemIndicator />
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
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-field={field}>
      <Select
        className="w-full"
        isDisabled={isDisabled}
        isInvalid={Boolean(error)}
        placeholder={placeholder}
        selectedKey={value}
        variant="secondary"
        onBlur={onBlur}
        onSelectionChange={(k) => {
          if (k !== null) onChange(String(k));
        }}
      >
        <Label>
          <FieldLabel label={label} optional={optional} />
        </Label>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        {error ? (
          <FieldError className="flex items-start gap-1.5 px-0 text-[13px] leading-snug font-medium">
            <TriangleExclamation aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span>{error}</span>
          </FieldError>
        ) : null}
        <Select.Popover>
          <ListBox>
            {options.map((o) => (
              <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                {o.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </div>
  );
}
