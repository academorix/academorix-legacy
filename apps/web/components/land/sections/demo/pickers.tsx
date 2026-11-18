"use client";

/**
 * The demo form's choice controls, by the picker rule (docs/standards/ui.md, "Choosing a value: one
 * picker, chosen by case"), built only from the library parts:
 *
 * - `Picker` in `single` mode: a HeroUI `Select` for a short list (up to 7 options: the role, the
 *   academy size and the country as the canvas v43 board draws them), a HeroUI `Autocomplete` (the
 *   search field pinned at the top of its popover) for a longer one;
 * - `Picker` in `multiple` mode: an `Autocomplete` with `selectionMode="multiple"`, the chosen
 *   values as library `Tag`s under the field, each with its remove button, a count in the field.
 *
 * The popover, the focus, the arrow keys, Escape and the check at the end of the chosen row are the
 * library's, on a phone too (the popover stands; no sheet of our own). What stays ours is the
 * search: case and diacritic insensitive, the match drawn stronger ("No matches" with the typed
 * words).
 *
 * Every state is the library's: rest, hover, pressed, focus visible, selected, open, disabled and
 * invalid (the danger edge, the message under the field, icon and words on one line).
 */
import { TriangleExclamation } from "@gravity-ui/icons";
import {
  Autocomplete,
  FieldError,
  Label,
  ListBox,
  SearchField,
  Select,
  Tag,
  TagGroup,
  type Key,
} from "@heroui/react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import type { LabeledOption } from "@/lib/marketing/content";
import type { DemoPickerCopy } from "@/lib/marketing/content/schema/land/demo";
import { fill } from "@/lib/marketing/copy";

import { matches } from "./picker-match";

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

/** The message of a library field: the danger icon and the words on one line. */
function PickerError({ children }: { children: string }) {
  return (
    <FieldError className="flex items-start gap-1.5 px-0 text-[13px] leading-snug font-medium">
      <TriangleExclamation aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </FieldError>
  );
}

/** A list longer than this gets the search field at the top (docs/standards/ui.md). */
const SEARCH_FROM = 8;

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

const keysOf = (k: Key | Key[] | null): string[] =>
  k === null ? [] : (Array.isArray(k) ? k : [k]).map((x) => String(x));

/**
 * One choice from a short list (`mode="single"`: a `Select`, an `Autocomplete` past seven options),
 * or several (`mode="multiple"`: an `Autocomplete` with the chosen values as `Tag`s).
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
  const multiple = mode === "multiple";
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const chosen = options.filter((o) => value.includes(o.id));
  const shownOptions = useMemo(
    () => (query.trim() ? options.filter((o) => matches(o.label, query)) : options),
    [options, query],
  );
  const heading = <Label>{<LabelText>{label}</LabelText>}</Label>;

  if (!multiple && options.length < SEARCH_FROM) {
    return (
      <div className="flex min-w-0 flex-col gap-1.5" data-field={field}>
        <Select
          className="w-full"
          isDisabled={isDisabled}
          isInvalid={Boolean(error)}
          placeholder={placeholder}
          selectedKey={value[0] ?? null}
          variant="secondary"
          onSelectionChange={(k) => onChange(k === null ? [] : [String(k)])}
        >
          {heading}
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          {error ? <PickerError>{error}</PickerError> : null}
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

  const selection = multiple
    ? {
        selectionMode: "multiple" as const,
        value: [...value],
        onChange: (k: Key | Key[] | null) => onChange(keysOf(k)),
      }
    : {
        selectionMode: "single" as const,
        value: value[0] ?? null,
        onChange: (k: Key | Key[] | null) => onChange(keysOf(k).slice(0, 1)),
      };
  const shown = (fallback: ReactNode) =>
    multiple
      ? chosen.length
        ? fill(copy.selected, { count: chosen.length })
        : fallback
      : (chosen[0]?.label ?? fallback);

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-1.5" data-field={field}>
      <Autocomplete<object, "single" | "multiple">
        {...selection}
        allowsEmptyCollection
        className="w-full"
        isDisabled={isDisabled}
        isInvalid={Boolean(error)}
        placeholder={placeholder}
        variant="secondary"
        onClear={() => onChange([])}
        onOpenChange={(open) => {
          // A fresh search every time the list opens.
          if (open && query) setQuery("");
          // Opened with the mouse, the library has no focusable trigger to give focus back to
          // (its button is a zero-width one), so focus fell to the page: put it on that button.
          if (!open) {
            window.setTimeout(() => {
              const now = document.activeElement;
              if (now && now !== document.body && !now.matches("main")) return;
              root.current?.querySelector<HTMLElement>('button[aria-haspopup="listbox"]')?.focus();
            }, 300);
          }
        }}
      >
        {heading}
        <Autocomplete.Trigger>
          <Autocomplete.Value>
            {({ defaultChildren }) => <span className="truncate">{shown(defaultChildren)}</span>}
          </Autocomplete.Value>
          {multiple && chosen.length ? <Autocomplete.ClearButton aria-label={copy.clear} /> : null}
          <Autocomplete.Indicator />
        </Autocomplete.Trigger>
        {error ? <PickerError>{error}</PickerError> : null}
        <Autocomplete.Popover className="min-w-64">
          <Autocomplete.Filter filter={() => true} inputValue={query} onInputChange={setQuery}>
            <SearchField autoFocus aria-label={copy.search} fullWidth variant="secondary">
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input className="text-base sm:text-sm" placeholder={copy.search} />
                <SearchField.ClearButton aria-label={copy.clearSearch} />
              </SearchField.Group>
            </SearchField>
            <ListBox
              aria-label={label}
              className="max-h-80 overflow-y-auto"
              renderEmptyState={() => (
                <div className="px-3 py-2 text-sm text-muted" role="status">
                  {fill(copy.noMatches, { query: query.trim() })}
                </div>
              )}
            >
              {shownOptions.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  <Highlight label={o.label} query={query} />
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Autocomplete.Filter>
        </Autocomplete.Popover>
      </Autocomplete>
      {multiple && chosen.length ? (
        <TagGroup
          aria-label={label}
          size="sm"
          onRemove={(keys) => onChange(value.filter((v) => !keys.has(v)))}
        >
          <TagGroup.List>
            {chosen.map((o) => (
              <Tag key={o.id} id={o.id} textValue={o.label}>
                {o.label}
                <Tag.RemoveButton aria-label={fill(copy.remove, { label: o.label })} />
              </Tag>
            ))}
          </TagGroup.List>
        </TagGroup>
      ) : null}
    </div>
  );
}
