import {
  Autocomplete,
  Description,
  FieldError,
  Header,
  Label,
  ListBox,
  SearchField,
  Select,
  Spinner,
  Tag,
  TagGroup,
  type Key,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";

import { useT } from "@/lib/i18n";

import {
  groupOptions,
  matchesQuery,
  SEARCH_THRESHOLD,
  type PickerFieldProps,
  type PickerOption,
} from "./types";

/*
 * The field every console picker renders: a select-style trigger (a button — nothing to type
 * over) that opens a list. Short lists (≤ SEARCH_THRESHOLD options) are a plain HeroUI
 * `Select` (type-ahead still jumps to an option); longer lists and async searches are a HeroUI
 * `Autocomplete` — the same trigger, with a search field at the top of the popover that
 * filters the options. Both keep section headers (`option.group`), the muted second line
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
  /** Search in the popover. Default: on above SEARCH_THRESHOLD options or with `onQueryChange`. */
  searchable?: boolean;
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
  const searchable =
    props.searchable ?? (Boolean(onQueryChange) || options.length > SEARCH_THRESHOLD);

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
    () =>
      searchable && filterLocally ? options.filter((o) => matchesQuery(o, query)) : [...options],
    [options, query, searchable, filterLocally],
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
      <span className="flex min-w-0 items-center gap-2">
        {!props.multiple && selected[0] ? renderStart?.(selected[0]) : null}
        <span className="truncate">{valueText}</span>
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
    className: props.multiple ? undefined : (className ?? "w-full"),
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

  const field = searchable ? (
    <Autocomplete<object, "single" | "multiple">
      {...root}
      {...selection}
      allowsEmptyCollection
      onKeyDown={clearFromKeyboard}
    >
      {labelEl}
      <Autocomplete.Trigger>
        {startAdornment}
        <Autocomplete.Value>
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
              <SearchField.Input placeholder={t("console.picker.search")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {listbox}
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  ) : (
    <Select<object, "single" | "multiple"> {...root} {...selection}>
      {labelEl}
      <Select.Trigger>
        {startAdornment}
        <Select.Value>{({ defaultChildren }) => shownValue(defaultChildren)}</Select.Value>
        {showClear ? <Select.ClearButton /> : null}
        <Select.Indicator />
      </Select.Trigger>
      {help}
      {err}
      <Select.Popover>{listbox}</Select.Popover>
    </Select>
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
