import {
  Autocomplete,
  Description,
  FieldError,
  Header,
  Label,
  ListBox,
  SearchField,
  Spinner,
  Tag,
  TagGroup,
  type Key,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import { groupOptions, matchesQuery, type PickerFieldProps, type PickerOption } from "./types";

/*
 * The field every console picker renders: a select-style trigger (a button — nothing to type
 * over) that opens a list with a search field at the top of the popover (a HeroUI
 * `Autocomplete`): every picker is searchable, however short the list (owner decision
 * 2026-11-11). The search input is 16px on narrow screens so iOS doesn't zoom the page, and
 * React Aria keeps the popover inside the visual viewport above the on-screen keyboard.
 * It keeps section headers (`option.group`), the muted second line
 * (`option.description`), tree indent (`option.depth`), disabled options, the label (or a
 * visually hidden one), help text, validation, form `name`, RTL and React Aria's keyboard
 * model (Enter / Space / ↓ opens, ↑/↓ moves, type to filter or jump, Esc closes).
 *
 * In `multiple` mode the list stays open while picking, the trigger shows the count and the
 * picked values sit under it as removable chips.
 *
 * Filtering is ours (accent- and case-insensitive over label, description and textValue), so
 * an async source (EntityCombobox's `load`) filters on the server through `onQueryChange`.
 */

interface Common extends PickerFieldProps {
  options: readonly PickerOption[];
  /** Controlled query (async search). Without it the field filters `options` itself. */
  onQueryChange?: (q: string) => void;
  isLoading?: boolean;
  /** "No matches" copy. */
  emptyLabel?: string;
  /** Show the clear (×) control while a value is picked. */
  clearable?: boolean;
  /** Filter locally. Off for async sources that already filtered. */
  filterLocally?: boolean;
  /** Visual variant of the trigger (secondary inside toolbars and surfaces). */
  variant?: "primary" | "secondary";
  /** The listbox's accessible name when the label is visually hidden. */
  ariaLabel?: string;
  /** Rendered before the option label (an icon, an avatar). */
  renderStart?: (o: PickerOption) => ReactNode;
  /** Rendered inside the trigger before the value (an icon). */
  startAdornment?: ReactNode;
  "data-testid"?: string;
}

export interface SingleSelectFieldProps extends Common {
  multiple?: false;
  value: string | null;
  onChange: (id: string | null) => void;
}

export interface MultiSelectFieldProps extends Common {
  multiple: true;
  value: readonly string[];
  onChange: (ids: string[]) => void;
}

export type SelectFieldProps = SingleSelectFieldProps | MultiSelectFieldProps;

/** See `root.className` below: the hidden <select> container without its -1px margin. */
const HIDDEN_SELECT_INSIDE_VIEWPORT = "[&_[data-testid=hidden-select-container]]:m-0!";

/** React Aria keys can't be "" — options with an empty id ("None", "All") use this key. */
const EMPTY_KEY = "__empty__";
const toKey = (id: string) => (id === "" ? EMPTY_KEY : id);
const fromKey = (k: Key) => (String(k) === EMPTY_KEY ? "" : String(k));

export function SelectField(props: SelectFieldProps) {
  const t = useT();
  const {
    label,
    hideLabel,
    description,
    placeholder,
    errorMessage,
    isRequired,
    isDisabled,
    className,
    name,
    onBlur,
    options,
    onQueryChange,
    isLoading,
    emptyLabel,
    clearable,
    filterLocally = true,
    variant,
    ariaLabel,
    renderStart,
    startAdornment,
  } = props;

  // Remember every option seen, so a picked value keeps its label when a later (async)
  // search no longer returns it.
  const [known] = useState(() => new Map<string, PickerOption>());
  for (const o of options) known.set(o.id, o);

  const selectedIds: readonly string[] = props.multiple
    ? props.value
    : props.value !== null
      ? [props.value]
      : [];
  const selected = selectedIds
    .map((id) => known.get(id))
    .filter((o): o is PickerOption => Boolean(o));

  const [query, setQuery] = useState("");
  const onSearch = (q: string) => {
    setQuery(q);
    onQueryChange?.(q);
  };

  const visible = useMemo(
    () => (filterLocally ? options.filter((o) => matchesQuery(o, query)) : [...options]),
    [options, query, filterLocally],
  );
  const groups = useMemo(() => groupOptions(visible), [visible]);

  const item = (o: PickerOption) => (
    <ListBox.Item key={o.id} id={toKey(o.id)} isDisabled={o.isDisabled} textValue={o.label}>
      <span
        className="flex min-w-0 flex-1 items-center gap-2"
        style={o.depth ? { paddingInlineStart: o.depth * 12 } : undefined}
      >
        {renderStart?.(o)}
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{o.label}</span>
          {o.description ? (
            <span className="type-small truncate text-muted">{o.description}</span>
          ) : null}
        </span>
      </span>
      <ListBox.ItemIndicator />
    </ListBox.Item>
  );

  const listbox = (
    <ListBox
      aria-label={ariaLabel ?? label}
      className="max-h-80 overflow-y-auto"
      renderEmptyState={() => (
        <div className="flex items-center gap-2 px-3 py-2 type-small text-muted" role="status">
          {isLoading ? (
            <>
              <Spinner size="sm" />
              {t("console.picker.searching")}
            </>
          ) : (
            (emptyLabel ?? t("console.picker.noMatches"))
          )}
        </div>
      )}
    >
      {groups.map((g) =>
        g.title ? (
          <ListBox.Section key={`group:${g.title}`}>
            <Header>{g.title}</Header>
            {g.items.map(item)}
          </ListBox.Section>
        ) : (
          g.items.map(item)
        ),
      )}
    </ListBox>
  );

  // What the trigger shows. Rendered from our own map, not React Aria's collection, so an
  // async pick that the current search no longer returns still shows its label.
  const valueText = props.multiple
    ? selectedIds.length > 1
      ? t("console.picker.selectedCount", { count: selectedIds.length })
      : (selected[0]?.label ?? null)
    : (selected[0]?.label ?? null);
  const shownValue = (defaultChildren: ReactNode) =>
    valueText === null ? (
      defaultChildren
    ) : (
      // `title` gives the full words back to a pointer when a narrow field cuts them short. The
      // full text stays in the DOM (the "…" is CSS only): React Aria names the trigger button by
      // this value element plus the label (`aria-labelledby`), so a screen reader hears both in
      // full. Never aria-hide it or add an aria-label here (select-field-a11y.test.mjs).
      <span className="flex min-w-0 items-center gap-2" title={valueText}>
        {!props.multiple && selected[0] ? renderStart?.(selected[0]) : null}
        <span className="min-w-0 truncate">{valueText}</span>
      </span>
    );

  const hasValue = selectedIds.length > 0;
  const showClear = Boolean(clearable && hasValue && !isDisabled);
  // The Autocomplete's clear (×) is pointer-only (tabIndex -1), so keyboard users clear with
  // Backspace / Delete on the trigger — the same shortcut HeroUI's Select.Trigger has.
  const clearFromKeyboard = (e: { key: string }) => {
    if (!showClear || (e.key !== "Backspace" && e.key !== "Delete")) return;
    if (props.multiple) props.onChange([]);
    else props.onChange(null);
  };
  const fieldPlaceholder =
    placeholder ?? (props.multiple ? t("console.picker.add") : t("console.picker.choose"));

  const root = {
    // React Aria's hidden native <select> (form value, autofill) sits in a 1px visually hidden
    // container fixed at the viewport's top-left with a -1px margin: in RTL that pixel is
    // scrollable, so every page with a picker scrolled sideways by 1px. No margin keeps it
    // inside the viewport, still clipped and invisible.
    className: clsx(
      props.multiple ? undefined : (className ?? "w-full"),
      HIDDEN_SELECT_INSIDE_VIEWPORT,
    ),
    "data-testid": props["data-testid"],
    fullWidth: true,
    isDisabled,
    isInvalid: Boolean(errorMessage),
    isRequired,
    name,
    placeholder: fieldPlaceholder,
    variant,
    onBlur: onBlur ? () => onBlur() : undefined,
    // A fresh search every time the list opens (reset on open, not on close, so the list
    // doesn't jump while the popover animates out).
    onOpenChange: (open: boolean) => {
      if (open && query) onSearch("");
    },
  };
  const selection = props.multiple
    ? {
        selectionMode: "multiple" as const,
        value: props.value.map(toKey),
        onChange: (keys: Key | Key[] | null) =>
          props.onChange(((keys ?? []) as Key[]).map(fromKey)),
      }
    : {
        selectionMode: "single" as const,
        value: props.value === null ? null : toKey(props.value),
        onChange: (k: Key | Key[] | null) =>
          props.onChange(k === null || Array.isArray(k) ? null : fromKey(k)),
      };

  const labelEl = <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>;
  const help = description ? <Description>{description}</Description> : null;
  const err = <FieldError>{errorMessage}</FieldError>;

  const field = (
    <Autocomplete<object, "single" | "multiple">
      {...root}
      {...selection}
      allowsEmptyCollection
      onKeyDown={clearFromKeyboard}
    >
      {labelEl}
      <Autocomplete.Trigger>
        {startAdornment}
        {/* `min-w-0`: HeroUI's value is `flex-1` with the default auto minimum, so a long label
            grew under the absolutely placed chevron instead of ending in an ellipsis before it. */}
        <Autocomplete.Value className="min-w-0 truncate">
          {({ defaultChildren }) => shownValue(defaultChildren)}
        </Autocomplete.Value>
        {isLoading ? <Spinner className="shrink-0" size="sm" /> : null}
        {showClear ? (
          <Autocomplete.ClearButton aria-label={t("console.picker.clear", { label })} />
        ) : null}
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      {help}
      {err}
      <Autocomplete.Popover className="min-w-64">
        <Autocomplete.Filter inputValue={query} onInputChange={onSearch}>
          <SearchField
            autoFocus
            aria-label={t("console.picker.searchLabel", { label })}
            name={name ? `${name}-search` : undefined}
            variant="secondary"
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                className="type-body sm:type-small"
                placeholder={t("console.picker.search")}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {listbox}
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );

  if (!props.multiple) return field;

  const onChangeMany = props.onChange;
  return (
    <div className={clsx("flex min-w-0 flex-col gap-1.5", className ?? "w-full")}>
      {field}
      {selected.length ? (
        <TagGroup
          aria-label={t("console.picker.selectedList", { label })}
          size="sm"
          onRemove={(keys) => onChangeMany(props.value.filter((id) => !keys.has(toKey(id))))}
        >
          <TagGroup.List>
            {selected.map((o) => (
              <Tag key={toKey(o.id)} id={toKey(o.id)} textValue={o.label}>
                {o.label}
                <Tag.RemoveButton aria-label={t("console.picker.remove", { item: o.label })} />
              </Tag>
            ))}
          </TagGroup.List>
        </TagGroup>
      ) : null}
    </div>
  );
}
