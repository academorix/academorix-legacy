import { useT } from "@/lib/i18n";
import { Xmark } from "@gravity-ui/icons";
import {
  ComboBox,
  Description,
  FieldError,
  Header,
  Input,
  Label,
  ListBox,
  Spinner,
  Tag,
  TagGroup,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";

import { groupOptions, matchesQuery, type PickerFieldProps, type PickerOption } from "./types";

/*
 * The one ComboBox every console picker renders (HeroUI v3 ComboBox → React Aria): a text
 * input that filters, grouped sections with headers, a description line per option, empty
 * and loading states, keyboard (↑/↓, Enter, Esc, type to filter), an optional clear button
 * and — in multiple mode — the picked values as removable chips under the input.
 *
 * Filtering is ours (React Aria's is switched off), so the same component serves a fixed
 * list (EnumCombobox), an async search (EntityCombobox) and the scope tree (ScopeCombobox).
 */

interface Common extends PickerFieldProps {
  options: readonly PickerOption[];
  /** Controlled query (async search). Without it the field filters `options` itself. */
  onQueryChange?: (q: string) => void;
  isLoading?: boolean;
  /** "No matches" copy. */
  emptyLabel?: string;
  /** Show the clear (×) button while a value is picked. */
  clearable?: boolean;
  /** Filter locally. Off for async sources that already filtered. */
  filterLocally?: boolean;
  /** Visual variant of the input (secondary inside toolbars). */
  variant?: "primary" | "secondary";
  /** The listbox's accessible name when the label is visually hidden. */
  ariaLabel?: string;
  /** Rendered before the option label (an icon, an avatar). */
  renderStart?: (o: PickerOption) => ReactNode;
  /** Rendered inside the input group before the text (an icon). */
  startAdornment?: ReactNode;
  /** Opens on focus (default) or on input only. */
  menuTrigger?: "focus" | "input" | "manual";
  "data-testid"?: string;
}

export interface SingleComboFieldProps extends Common {
  multiple?: false;
  value: string | null;
  onChange: (id: string | null) => void;
}

export interface MultiComboFieldProps extends Common {
  multiple: true;
  value: readonly string[];
  onChange: (ids: string[]) => void;
}

export type ComboFieldProps = SingleComboFieldProps | MultiComboFieldProps;

/** React Aria keys can't be "" — options with an empty id ("None", "All") use this key. */
const EMPTY_KEY = "__empty__";
const toKey = (id: string) => (id === "" ? EMPTY_KEY : id);
const fromKey = (k: string | number) => (String(k) === EMPTY_KEY ? "" : String(k));

export function ComboField(props: ComboFieldProps) {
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
    emptyLabel = t("console.picker.noMatches"),
    clearable,
    filterLocally = true,
    variant,
    ariaLabel,
    renderStart,
    startAdornment,
    menuTrigger = "focus",
  } = props;

  // Remember every option seen, so a picked value keeps its label when a later (async)
  // search no longer returns it. Kept in state (a ref written while rendering is impure),
  // updated during render by id and label only (never by object), so options rebuilt on every
  // render never loop. The current options win, so a changed label shows at once.
  const [known, setKnown] = useState<ReadonlyMap<string, PickerOption>>(
    () => new Map(options.map((o) => [o.id, o])),
  );
  // A new id, or a new label for a known one (so the last label seen is kept, as before).
  const unseen = options.filter((o) => known.get(o.id)?.label !== o.label);
  if (unseen.length > 0) setKnown(new Map([...known, ...unseen.map((o) => [o.id, o] as const)]));
  const lookup = (id: string) => options.find((o) => o.id === id) ?? known.get(id);

  const selectedIds = props.multiple ? props.value : props.value ? [props.value] : [];
  const selected = selectedIds.map(lookup).filter((o): o is PickerOption => Boolean(o));
  const singleLabel = !props.multiple && selected[0] ? selected[0].label : "";

  const [query, setQuery] = useState(singleLabel);
  // The value changed from outside (reset, a dependent field): show its label. Adjusted while
  // rendering; the seen label starts as the query does, so nothing runs on mount.
  const [seenLabel, setSeenLabel] = useState(singleLabel);
  if (seenLabel !== singleLabel) {
    setSeenLabel(singleLabel);
    if (!props.multiple) setQuery(singleLabel);
  }
  // The input shows the picked label in single mode; that isn't a search.
  const effective = !props.multiple && query === singleLabel ? "" : query;

  const visible = useMemo(() => {
    const list = filterLocally ? options.filter((o) => matchesQuery(o, effective)) : [...options];
    // Keep the picked option(s) in the collection so React Aria can render their text.
    for (const s of selected) if (!list.some((o) => o.id === s.id)) list.push(s);
    return list;
  }, [options, effective, filterLocally, selected]);
  const groups = useMemo(() => groupOptions(visible), [visible]);

  const onInput = (v: string) => {
    setQuery(v);
    onQueryChange?.(!props.multiple && v === singleLabel ? "" : v);
  };

  const item = (o: PickerOption) => (
    <ListBox.Item key={o.id} id={o.id} isDisabled={o.isDisabled} textValue={o.label}>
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

  const hasValue = selectedIds.length > 0;
  const clear = () => {
    setQuery("");
    onQueryChange?.("");
    if (props.multiple) props.onChange([]);
    else props.onChange(null);
  };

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
            emptyLabel
          )}
        </div>
      )}
    >
      {groups.map((g) =>
        g.title ? (
          <ListBox.Section key={g.title}>
            <Header>{g.title}</Header>
            {g.items.map(item)}
          </ListBox.Section>
        ) : (
          g.items.map(item)
        ),
      )}
    </ListBox>
  );

  const labelEl = <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>;
  const inputGroup = (
    <ComboBox.InputGroup>
      {startAdornment}
      <Input
        className="w-full"
        placeholder={
          placeholder ??
          t(props.multiple ? "console.pickers.addPlaceholder" : "console.pickers.choosePlaceholder")
        }
      />
      {clearable && hasValue && !isDisabled ? (
        <button
          aria-label={t("console.pickers.clearLabel", { label })}
          className="grid size-6 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
          type="button"
          onClick={clear}
        >
          <Xmark aria-hidden className="size-3.5" />
        </button>
      ) : null}
      {isLoading ? <Spinner className="me-1 shrink-0" size="sm" /> : null}
      <ComboBox.Trigger />
    </ComboBox.InputGroup>
  );
  const help = description ? <Description>{description}</Description> : null;
  const err = <FieldError>{errorMessage}</FieldError>;

  if (props.multiple) {
    return (
      <div className={clsx("flex min-w-0 flex-col gap-1.5", className ?? "w-full")}>
        <ComboBox<object, "multiple">
          allowsEmptyCollection
          data-testid={props["data-testid"]}
          defaultFilter={() => true}
          fullWidth
          inputValue={query}
          isDisabled={isDisabled}
          isInvalid={Boolean(errorMessage)}
          isRequired={isRequired}
          menuTrigger={menuTrigger}
          name={name}
          selectionMode="multiple"
          value={props.value.map(toKey)}
          variant={variant}
          onBlur={onBlur}
          onChange={(keys) => {
            props.onChange((keys as readonly (string | number)[]).map(fromKey));
            setQuery("");
            onQueryChange?.("");
          }}
          onInputChange={onInput}
        >
          {labelEl}
          {inputGroup}
          {help}
          {err}
          <ComboBox.Popover>{listbox}</ComboBox.Popover>
        </ComboBox>
        {selected.length ? (
          <TagGroup
            aria-label={t("console.pickers.selectedLabel", { label })}
            size="sm"
            onRemove={(keys) => props.onChange(props.value.filter((id) => !keys.has(id)))}
          >
            <TagGroup.List>
              {selected.map((o) => (
                <Tag key={toKey(o.id)} id={toKey(o.id)} textValue={o.label}>
                  {o.label}
                  <Tag.RemoveButton
                    aria-label={t("console.pickers.removeItem", { name: o.label })}
                  />
                </Tag>
              ))}
            </TagGroup.List>
          </TagGroup>
        ) : null}
      </div>
    );
  }

  return (
    <ComboBox
      allowsEmptyCollection
      className={className ?? "w-full"}
      data-testid={props["data-testid"]}
      defaultFilter={() => true}
      fullWidth
      inputValue={query}
      isDisabled={isDisabled}
      isInvalid={Boolean(errorMessage)}
      isRequired={isRequired}
      menuTrigger={menuTrigger}
      name={name}
      value={props.value === null ? null : toKey(props.value)}
      variant={variant}
      onBlur={() => {
        // Leaving the field restores the picked label (or empties a half-typed query).
        setQuery(singleLabel);
        onBlur?.();
      }}
      onChange={(k) => {
        const id = k === null || k === undefined ? null : fromKey(k);
        props.onChange(id);
        const next = id ? (lookup(id)?.label ?? "") : "";
        setQuery(next);
        onQueryChange?.("");
      }}
      onInputChange={onInput}
    >
      {labelEl}
      {inputGroup}
      {help}
      {err}
      <ComboBox.Popover>{listbox}</ComboBox.Popover>
    </ComboBox>
  );
}
