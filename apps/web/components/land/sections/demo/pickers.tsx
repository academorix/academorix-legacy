"use client";

/**
 * The demo form's choice controls, by the picker rule (docs/standards/ui.md, "Choosing a value: one
 * picker, chosen by case"):
 *
 * - `Segmented`: 2 to 4 short options, one choice, all visible (role, academy size). React Aria's
 *   toggle button group in single mode, so it is a radio group to assistive technology.
 * - `Picker`: a list in a popover 4px under the field (a plain list up to 7 options: the country),
 *   or in multiple mode with chips in the field and a check per option (the sports). A list of
 *   more than 7 options has the search field pinned at its top (case and diacritic insensitive,
 *   the match drawn stronger, "No matches" with Clear search); in multiple mode the options chosen
 *   when it opened are pinned at the top. At phone width
 *   it opens as a bottom sheet over the scrim (a native `<dialog>`: the page goes inert, Escape and a
 *   press on the scrim close it, focus returns to the field).
 *
 * Every state: rest, hover, pressed, focus visible, selected (accent tint and a check), open,
 * disabled and invalid (danger edge, the message under the field, icon and words on one line).
 */
import { Check, ChevronDown, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Button, ListBox, SearchField, Tag, TagGroup } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Key, Selection } from "react-aria-components";
import { ToggleButton, ToggleButtonGroup } from "react-aria-components";

import type { LabeledOption } from "@/lib/marketing/content";
import type { DemoPickerCopy } from "@/lib/marketing/content/schema/land/demo";
import { fill } from "@/lib/marketing/copy";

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

/** A field label whose trailing "(…)" (optional, choose all that apply) is drawn quieter. */
export function LabelText({ children }: { children: string }) {
  const m = /^(.*?)\s*(\([^()]+\))$/.exec(children);
  if (!m) return children;
  return (
    <>
      {m[1]} <span className="ld-opt">{m[2]}</span>
    </>
  );
}

const keysOf = (s: Selection): string[] => (s === "all" ? [] : [...s].map((k: Key) => String(k)));

/* ------------------------------------------------------------------------------------ segmented */

export function Segmented({
  label,
  options,
  value,
  onChange,
  error,
  isDisabled,
  field,
}: {
  label: string;
  options: readonly LabeledOption[];
  value: string | null;
  onChange: (v: string) => void;
  error?: string;
  isDisabled?: boolean;
  /** The form's field key (`data-field`, where focus goes when it needs attention). */
  field: string;
}) {
  const id = useId();
  return (
    <div className="@container flex min-w-0 flex-col gap-1.5" data-field={field}>
      <span className="text-sm font-medium" id={`${id}-label`}>
        <LabelText>{label}</LabelText>
      </span>
      <ToggleButtonGroup
        disallowEmptySelection
        aria-describedby={error ? `${id}-error` : undefined}
        aria-labelledby={`${id}-label`}
        className={cn(
          "grid grid-cols-1 gap-1 rounded-field bg-default p-1 @min-[400px]:grid-cols-2",
          error && "shadow-[inset_0_0_0_1px_var(--danger)]",
        )}
        isDisabled={isDisabled}
        selectedKeys={value ? [value] : []}
        selectionMode="single"
        onSelectionChange={(keys) => {
          const [next] = keysOf(keys);
          if (next) onChange(next);
        }}
      >
        {options.map((o) => (
          <ToggleButton
            key={o.id}
            className={cn(
              "flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-[calc(var(--radius-field,4px)-1px)] px-3 text-[14px] font-medium whitespace-nowrap text-muted outline-none",
              "transition-[color,background-color,box-shadow] duration-140 ease-out",
              "data-hovered:not-data-selected:bg-surface-secondary data-hovered:not-data-selected:text-foreground",
              "data-pressed:not-data-selected:bg-surface-tertiary data-pressed:scale-[0.98] motion-reduce:data-pressed:scale-100",
              "data-selected:bg-accent-soft data-selected:font-semibold data-selected:text-accent-soft-foreground data-selected:shadow-[inset_0_0_0_1px_var(--keyline)]",
              "data-focus-visible:outline-2 data-focus-visible:outline-offset-2 data-focus-visible:outline-focus",
              "data-disabled:opacity-50",
            )}
            id={o.id}
          >
            {({ isSelected }) => (
              <>
                {isSelected ? <Check aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                {o.label}
              </>
            )}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      {error ? <FieldMessage id={`${id}-error`}>{error}</FieldMessage> : null}
    </div>
  );
}

/* --------------------------------------------------------------------------------------- picker */

const PHONE = "(max-width: 767px)";

/** A list longer than this gets the search field at the top (docs/standards/ui.md). */
const SEARCH_FROM = 8;

/**
 * Case and diacritic insensitive form of a label or a query: Latin accents, Arabic harakat and
 * alef forms, Russian ё.
 */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ё/gi, "е")
    .toLocaleLowerCase();

/** The label with the typed text drawn stronger (only where it matches letter for letter). */
function Highlight({ label, query }: { label: string; query: string }) {
  const q = query.trim();
  const at = q ? label.toLocaleLowerCase().indexOf(q.toLocaleLowerCase()) : -1;
  if (at < 0) return label;
  return (
    <>
      {label.slice(0, at)}
      <b className="font-bold">{label.slice(at, at + q.length)}</b>
      {label.slice(at + q.length)}
    </>
  );
}

/** The rows of the list: 4px apart, 6px from the panel's edge, the check at the end. */
function Options({
  labelId,
  options,
  multiple,
  selected,
  query,
  autoFocus,
  onSelect,
}: {
  labelId: string;
  options: readonly LabeledOption[];
  multiple: boolean;
  selected: readonly string[];
  /** What was typed in the search field (the match is drawn stronger). */
  query: string;
  /** Focus moves into the list on open (not when the search field takes it). */
  autoFocus: boolean;
  onSelect: (keys: string[]) => void;
}) {
  return (
    <ListBox
      autoFocus={autoFocus ? (selected.length ? "first" : true) : undefined}
      aria-labelledby={labelId}
      className="flex flex-col gap-1 p-1.5 *:mt-0!"
      selectedKeys={selected}
      selectionMode={multiple ? "multiple" : "single"}
      // Escape closes the list (and never clears the choices).
      escapeKeyBehavior="none"
      shouldFocusWrap
      onSelectionChange={(keys) => onSelect(keysOf(keys))}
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
          <span className="min-w-0 flex-1 truncate">
            <Highlight label={o.label} query={query} />
          </span>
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

/**
 * One choice from a short list (`mode="single"`), or several (`mode="multiple"`: chips in the
 * field, each with its remove button; Backspace on the field removes the last one).
 */
export function Picker({
  label,
  placeholder,
  options,
  mode,
  value,
  onChange,
  error,
  isDisabled,
  field,
  copy,
}: {
  label: string;
  placeholder: string;
  options: readonly LabeledOption[];
  mode: "single" | "multiple";
  value: readonly string[];
  onChange: (v: string[]) => void;
  error?: string;
  isDisabled?: boolean;
  field: string;
  copy: DemoPickerCopy;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const errorId = `${id}-error`;
  const multiple = mode === "multiple";
  const [open, setOpen] = useState<false | "popover" | "sheet">(false);
  const [focused, setFocused] = useState(false);
  const [query, setQuery] = useState("");
  // Multiple mode: the options chosen when the list opened are pinned at the top while it is open.
  const [order, setOrder] = useState<readonly LabeledOption[]>(options);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const searchable = options.length >= SEARCH_FROM;
  const chosen = options.filter((o) => value.includes(o.id));
  const shownOptions = query.trim()
    ? order.filter((o) => fold(o.label).includes(fold(query.trim())))
    : order;
  // A chosen value that is not an option any more, or hidden by the search, is kept, never
  // dropped by the next change.
  const choose = (keys: string[]) => {
    const kept = value.filter((v) => !shownOptions.some((o) => o.id === v));
    onChange([...kept, ...keys.filter((k) => !kept.includes(k))]);
    if (!multiple) close(true);
  };

  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery("");
    if (refocus) requestAnimationFrame(() => trigger.current?.focus());
  };

  /** Arrow down from the search field moves into the list. */
  const intoList = (from: HTMLElement) =>
    from.closest("[data-picker-panel]")?.querySelector<HTMLElement>('[role="option"]')?.focus();

  const panel = (
    <>
      {searchable ? (
        <div className="border-b border-separator p-1.5">
          <SearchField
            autoFocus
            aria-label={copy.search}
            fullWidth
            value={query}
            variant="secondary"
            onChange={setQuery}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                className="text-base sm:text-[15px]"
                placeholder={copy.search}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    intoList(e.currentTarget);
                  }
                }}
              />
              <SearchField.ClearButton aria-label={copy.clearSearch} />
            </SearchField.Group>
          </SearchField>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {shownOptions.length ? (
          <Options
            autoFocus={!searchable}
            labelId={labelId}
            multiple={multiple}
            options={shownOptions}
            query={query}
            selected={value}
            onSelect={choose}
          />
        ) : (
          <div className="flex flex-col items-start gap-2 px-4 py-4" role="status">
            <span className="text-[14px] text-muted">
              {fill(copy.noMatches, { query: query.trim() })}
            </span>
            <Button
              className="rounded-(--radius)"
              size="sm"
              variant="secondary"
              onPress={() => setQuery("")}
            >
              {copy.clearSearch}
            </Button>
          </div>
        )}
      </div>
    </>
  );

  // The popover closes on a press outside it and on Escape (focus back on the field).
  useEffect(() => {
    if (open !== "popover") return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close(false);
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
    // `close` only sets state and focuses the field.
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
    setQuery("");
    setOrder(
      multiple
        ? [
            ...options.filter((o) => value.includes(o.id)),
            ...options.filter((o) => !value.includes(o.id)),
          ]
        : options,
    );
    setOpen(window.matchMedia(PHONE).matches ? "sheet" : "popover");
  };

  const shown = multiple
    ? chosen.length
      ? fill(copy.selected, { count: chosen.length })
      : placeholder
    : (chosen[0]?.label ?? placeholder);

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-1.5" data-field={field}>
      <span className="text-sm font-medium" id={labelId}>
        <LabelText>{label}</LabelText>
      </span>
      <div className="relative">
        <div
          className="input input--secondary flex min-h-10 w-full flex-wrap items-center gap-1.5 py-1.5"
          data-disabled={isDisabled ? "true" : undefined}
          data-focused={focused || open ? "true" : undefined}
          data-invalid={error ? "true" : undefined}
        >
          {multiple && chosen.length ? (
            <TagGroup
              aria-label={label}
              className="contents"
              size="sm"
              onRemove={(keys) =>
                onChange(value.filter((v) => !keysOf(keys as Selection).includes(v)))
              }
            >
              <TagGroup.List className="flex flex-wrap gap-1.5">
                {chosen.map((o) => (
                  <Tag key={o.id} className="bg-surface" id={o.id} textValue={o.label}>
                    {o.label}
                    <Tag.RemoveButton aria-label={fill(copy.remove, { label: o.label })} />
                  </Tag>
                ))}
              </TagGroup.List>
            </TagGroup>
          ) : null}
          {/* states: the field around it (.input) carries hover, focus, invalid and disabled */}
          <button
            ref={trigger}
            aria-describedby={error ? errorId : undefined}
            aria-expanded={Boolean(open)}
            aria-haspopup="listbox"
            aria-invalid={error ? true : undefined}
            aria-labelledby={`${labelId} ${valueId}`}
            className="flex min-h-7 min-w-24 flex-1 items-center gap-2 text-start outline-none hover:text-foreground focus-visible:outline-none disabled:cursor-(--cursor-disabled)"
            disabled={isDisabled}
            type="button"
            onBlur={() => setFocused(false)}
            onClick={() => (open ? close(false) : show())}
            onFocus={(e) => setFocused(e.currentTarget.matches(":focus-visible"))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && !open) {
                e.preventDefault();
                show();
              }
              if (e.key === "Backspace" && multiple && value.length) onChange(value.slice(0, -1));
            }}
          >
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                chosen.length ? "" : "text-field-placeholder",
              )}
              id={valueId}
            >
              {shown}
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
            data-picker-panel=""
            onBlur={(e) => {
              if (!root.current?.contains(e.relatedTarget as Node | null)) close(false);
            }}
          >
            {panel}
            {multiple ? (
              <div className="flex items-center justify-between gap-3 border-t border-separator px-3 py-2">
                <span aria-live="polite" className="text-[13px] text-muted">
                  {chosen.length ? fill(copy.selected, { count: chosen.length }) : ""}
                </span>
                <Button
                  className="rounded-(--radius)"
                  isDisabled={!value.length}
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange([])}
                >
                  {copy.clear}
                </Button>
              </div>
            ) : null}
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
          <div className="flex min-h-0 flex-1 flex-col" data-picker-panel="">
            <div className="flex items-center gap-2 border-b border-separator py-2 ps-4 pe-2">
              <span className="flex-1 text-base font-semibold" id={`${id}-sheet`}>
                {label.replace(/\s*\([^()]+\)$/, "")}
              </span>
              <button
                aria-label={copy.close}
                className="grid size-11 place-items-center rounded-(--radius) hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                type="button"
                onClick={() => close(true)}
              >
                <Xmark aria-hidden="true" className="size-5" />
              </button>
            </div>
            {panel}
            {multiple ? (
              <div className="flex items-center gap-3 border-t border-separator px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
                <span aria-live="polite" className="flex-1 text-[14px] text-muted">
                  {chosen.length ? fill(copy.selected, { count: chosen.length }) : ""}
                </span>
                <Button
                  className="rounded-(--radius)"
                  isDisabled={!value.length}
                  variant="ghost"
                  onPress={() => onChange([])}
                >
                  {copy.clear}
                </Button>
                <Button
                  className="rounded-(--radius)"
                  variant="secondary"
                  onPress={() => close(true)}
                >
                  {copy.done}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
