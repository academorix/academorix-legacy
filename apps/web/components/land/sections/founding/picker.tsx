"use client";

/**
 * The application's one-from-a-list fields (country, athletes today, what the academy uses today),
 * by the picker rule (docs/standards/ui.md, "Choosing a value: one picker, chosen by case"): a
 * HeroUI `Select` for a short list. The popover, the focus, the arrow keys, Escape and the check at
 * the end of the chosen row are the library's, on a phone too (the popover stands; no sheet of our
 * own).
 *
 * Every state is the library's: rest, hover, focus visible, open, selected, disabled while the
 * application is on its way, and invalid (danger edge, the message under the field, icon and words
 * on one line).
 */
import { TriangleExclamation } from "@gravity-ui/icons";
import { FieldError, Label, ListBox, Select } from "@heroui/react";
import type { ReactNode } from "react";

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
}) {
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
