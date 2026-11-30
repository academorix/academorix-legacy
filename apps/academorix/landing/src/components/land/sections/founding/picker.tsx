"use client";

/**
 * The application's one-from-a-list fields (country, athletes today, what the academy uses today),
 * by the picker rule (apps/academorix/docs/src/internal/standards/ui.md, "Choosing a value: one picker, chosen by case"): a
 * HeroUI `Select` for a short list (the popover, the focus, the arrow keys, Escape and the check at
 * the end of the chosen row are the library's). On a phone the list opens as a BOTTOM SHEET, as the
 * standard requires ("On phones the picker opens as a bottom sheet"): the library's `Drawer` holding
 * the same `ListBox` (the check at the end of the row), the same pattern as the pricing currency picker.
 * A long list (country) has a search field at the top of its popover or sheet; when nothing matches
 * the typed text the list says so ("No matches for “{query}”"), never an empty box or a dash.
 *
 * Every state is the library's: rest, hover, focus visible, open, selected, disabled while the
 * application is on its way, and invalid (danger edge, the message under the field, icon and words
 * on one line).
 */
import { ChevronDown, TriangleExclamation } from "@gravity-ui/icons";
import {
  Autocomplete,
  Button,
  Drawer,
  FieldError,
  Label,
  ListBox,
  SearchField,
} from "@heroui/react";
import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import type { LabeledOption } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { matches } from "../demo/picker-match";

/** A list longer than this gets the search field at the top of its popover or sheet (ui.md). */
const SEARCH_FROM = 8;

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
  noMatchesLabel,
  clearSearchLabel,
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
  /** What a searched list says when nothing matches the typed text ("No matches for “{query}”"). */
  noMatchesLabel: string;
  /**
   * Accessible name of the search field's icon-only clear button ("Clear search"), from the
   * dictionary: the library's own name is English on every page.
   */
  clearSearchLabel: string;
}) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const errorId = useId();
  const valueId = useId();
  const [query, setQuery] = useState("");
  const shownOptions = useMemo(
    () => (query.trim() ? options.filter((o) => matches(o.label, query)) : options),
    [options, query],
  );
  const withSearch = options.length >= SEARCH_FROM;
  /** The searched list's empty state: the typed text with "no matches", read out as it changes. */
  const noMatches = () => (
    <div className="px-3 py-2 text-sm text-muted" role="status">
      {fill(noMatchesLabel, { query: query.trim() })}
    </div>
  );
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
          aria-labelledby={`${labelId} ${valueId}`}
          className={`min-h-11 w-full justify-between font-normal ${error ? "border border-danger" : ""}`}
          isDisabled={isDisabled}
          variant="secondary"
          onPress={() => {
            setQuery("");
            setOpen(true);
          }}
        >
          <span className={chosen ? "" : "text-muted"} id={valueId}>
            {chosen ?? placeholder}
          </span>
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
              {withSearch ? (
                <div className="px-4 pb-2">
                  <SearchField
                    fullWidth
                    aria-label={label}
                    value={query}
                    variant="secondary"
                    onChange={setQuery}
                  >
                    <SearchField.Group>
                      <SearchField.SearchIcon />
                      <SearchField.Input className="text-base" placeholder={placeholder} />
                      <SearchField.ClearButton aria-label={clearSearchLabel} />
                    </SearchField.Group>
                  </SearchField>
                </div>
              ) : null}
              <Drawer.Body className="min-h-0 flex-1 overflow-y-auto p-0">
                <ListBox
                  aria-label={label}
                  renderEmptyState={noMatches}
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
                  {shownOptions.map((o) => (
                    <ListBox.Item
                      key={o.id}
                      className="min-h-11 data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold"
                      id={o.id}
                      textValue={o.label}
                    >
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
      <Autocomplete<object, "single">
        allowsEmptyCollection
        className="w-full"
        isDisabled={isDisabled}
        isInvalid={Boolean(error)}
        placeholder={placeholder}
        selectionMode="single"
        value={value}
        variant="secondary"
        onBlur={onBlur}
        onChange={(k) => {
          if (k !== null && !Array.isArray(k)) onChange(String(k));
        }}
        onOpenChange={(o) => {
          if (o && query) setQuery("");
        }}
      >
        <Label>
          <FieldLabel label={label} optional={optional} />
        </Label>
        {/* tabIndex -1: a press with the mouse puts focus on the trigger, so the library gives it back there when the list closes */}
        <Autocomplete.Trigger tabIndex={-1}>
          <Autocomplete.Value />
          <Autocomplete.Indicator />
        </Autocomplete.Trigger>
        {error ? (
          <FieldError className="flex items-start gap-1.5 px-0 text-[13px] leading-snug font-medium">
            <TriangleExclamation aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span>{error}</span>
          </FieldError>
        ) : null}
        <Autocomplete.Popover className="min-w-64">
          {withSearch ? (
            <Autocomplete.Filter filter={() => true} inputValue={query} onInputChange={setQuery}>
              <SearchField autoFocus aria-label={label} fullWidth variant="secondary">
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input className="text-base sm:text-sm" placeholder={placeholder} />
                  <SearchField.ClearButton aria-label={clearSearchLabel} />
                </SearchField.Group>
              </SearchField>
              <ListBox
                aria-label={label}
                className="max-h-80 overflow-y-auto"
                renderEmptyState={noMatches}
              >
                {shownOptions.map((o) => (
                  <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                    {o.label}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Autocomplete.Filter>
          ) : (
            <ListBox aria-label={label}>
              {options.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  {o.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          )}
        </Autocomplete.Popover>
      </Autocomplete>
    </div>
  );
}
