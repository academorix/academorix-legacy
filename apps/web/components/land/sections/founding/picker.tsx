"use client";

/**
 * The application's one-from-a-list fields (country, athletes today, what the academy uses today),
 * by the picker rule (docs/standards/ui.md, "Choosing a value: one picker, chosen by case"): a
 * plain list in a popover 4px under the field; at phone width a bottom sheet over the scrim (a
 * native `<dialog>`: the page goes inert, Escape and a press on the scrim close it, focus returns
 * to the field). The same pattern as the demo form's picker, kept here so the two areas do not
 * depend on each other.
 *
 * Every state: rest, hover, focus visible, open, selected (accent tint and a check), disabled while
 * the application is on its way, and invalid (danger edge, the message under the field, icon and
 * words on one line).
 */
import { Check, ChevronDown, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { ListBox } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Key, Selection } from "react-aria-components";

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

const PHONE = "(max-width: 767px)";
const keyOf = (s: Selection): string | null =>
  s === "all" ? null : ([...s].map((k: Key) => String(k))[0] ?? null);

/** The rows of the list: 4px apart, 6px from the panel's edge, the check at the end. */
function Options({
  labelId,
  options,
  selected,
  onSelect,
}: {
  labelId: string;
  options: readonly LabeledOption[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <ListBox
      autoFocus={selected ? "first" : true}
      aria-labelledby={labelId}
      className="flex flex-col gap-1 p-1.5 *:mt-0!"
      disallowEmptySelection
      // Escape closes the list (and never clears the choice).
      escapeKeyBehavior="none"
      selectedKeys={selected ? [selected] : []}
      selectionMode="single"
      shouldFocusWrap
      onSelectionChange={(keys) => {
        const k = keyOf(keys);
        if (k) onSelect(k);
      }}
    >
      {options.map((o) => (
        <ListBox.Item
          key={o.id}
          className={cn(
            "min-h-10 rounded-field ps-3 text-base sm:text-[15px]",
            "data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold data-[selected=true]:text-accent-soft-foreground",
          )}
          id={o.id}
          textValue={o.label}
        >
          {o.label}
          <ListBox.ItemIndicator>
            {({ isSelected }) =>
              isSelected ? <Check aria-hidden="true" className="size-4 text-mark" /> : null
            }
          </ListBox.ItemIndicator>
        </ListBox.Item>
      ))}
    </ListBox>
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
  isRequired,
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
  /** Called when the field loses focus with its list closed (the field is checked then). */
  onBlur?: () => void;
  error?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
  /** The form's field key (`data-field`, where focus goes when it needs attention). */
  field: string;
  /** Accessible name of the phone sheet's close button. */
  closeLabel: string;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const errorId = `${id}-error`;
  const [open, setOpen] = useState<false | "popover" | "sheet">(false);
  const [focused, setFocused] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const chosen = options.find((o) => o.id === value);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => trigger.current?.focus());
  };
  const choose = (key: string) => {
    onChange(key);
    close(true);
  };

  // The popover closes on a press outside it and on Escape (focus back on the field).
  useEffect(() => {
    if (open !== "popover") return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        close(false);
        onBlur?.();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
    // `close` only sets state and focuses the field; `onBlur` is read when the list closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The phone sheet is a native modal dialog: inert page, Escape, focus returned on close.
  useEffect(() => {
    const d = sheet.current;
    if (!d) return;
    if (open === "sheet" && !d.open) d.showModal();
    if (open !== "sheet" && d.open) d.close();
  }, [open]);

  const show = () => {
    if (isDisabled) return;
    setOpen(window.matchMedia(PHONE).matches ? "sheet" : "popover");
  };

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-1.5" data-field={field}>
      <span className="text-sm font-medium" id={labelId}>
        <FieldLabel label={label} optional={optional} />
      </span>
      <div className="relative">
        <div
          className="input input--secondary flex min-h-10 w-full items-center py-1.5"
          data-disabled={isDisabled ? "true" : undefined}
          data-focused={focused || open ? "true" : undefined}
          data-invalid={error ? "true" : undefined}
        >
          {/* states: the field around it (.input) carries hover, focus, invalid and disabled */}
          <button
            ref={trigger}
            aria-describedby={error ? errorId : undefined}
            aria-expanded={Boolean(open)}
            aria-haspopup="listbox"
            aria-invalid={error ? true : undefined}
            aria-labelledby={`${labelId} ${valueId}`}
            aria-required={isRequired || undefined}
            className="flex min-h-7 min-w-0 flex-1 items-center gap-2 text-start outline-none hover:text-foreground focus-visible:outline-none disabled:cursor-(--cursor-disabled)"
            disabled={isDisabled}
            type="button"
            onBlur={() => {
              setFocused(false);
              if (!open) onBlur?.();
            }}
            onClick={() => (open ? close(false) : show())}
            onFocus={(e) => setFocused(e.currentTarget.matches(":focus-visible"))}
            onKeyDown={(e) => {
              if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !open) {
                e.preventDefault();
                show();
              }
            }}
          >
            <span
              className={cn("min-w-0 flex-1 truncate", chosen ? "" : "text-field-placeholder")}
              id={valueId}
            >
              {chosen?.label ?? placeholder}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn("size-4 shrink-0 text-muted", open === "popover" && "rotate-180")}
            />
          </button>
        </div>
        {open === "popover" ? (
          <div
            className="absolute start-0 top-[calc(100%+4px)] z-30 flex max-h-80 w-full min-w-56 flex-col overflow-hidden rounded-(--radius-lg) bg-overlay shadow-(--overlay-shadow)"
            onBlur={(e) => {
              if (!root.current?.contains(e.relatedTarget as Node | null)) {
                close(false);
                onBlur?.();
              }
            }}
          >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <Options labelId={labelId} options={options} selected={value} onSelect={choose} />
            </div>
          </div>
        ) : null}
      </div>
      {error ? <FieldMessage id={errorId}>{error}</FieldMessage> : null}
      <dialog
        ref={sheet}
        aria-labelledby={`${id}-sheet`}
        className="inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none rounded-t-[16px] bg-overlay p-0 text-foreground shadow-(--overlay-shadow) open:flex open:flex-col"
        onClick={(e) => {
          // A press on the scrim (the dialog's own box, outside its content) closes it.
          if (e.target === e.currentTarget) close(true);
        }}
        onClose={() => {
          if (open === "sheet") close(true);
        }}
      >
        {open === "sheet" ? (
          <>
            <div className="flex items-center gap-2 border-b border-separator py-2 ps-4 pe-2">
              <span className="flex-1 text-base font-semibold" id={`${id}-sheet`}>
                {label}
              </span>
              <button
                aria-label={closeLabel}
                className="grid size-11 place-items-center rounded-(--radius) hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                type="button"
                onClick={() => close(true)}
              >
                <Xmark aria-hidden="true" className="size-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(12px,env(safe-area-inset-bottom))]">
              <Options labelId={labelId} options={options} selected={value} onSelect={choose} />
            </div>
          </>
        ) : null}
      </dialog>
    </div>
  );
}
