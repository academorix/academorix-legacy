import {
  Autocomplete,
  Button,
  Description,
  FieldError,
  ListBox,
  SearchField,
  type Key,
} from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { FieldLabel } from "@/components/field-label/field-label";
import { useI18n } from "@/components/i18n/i18n";
import { matchesQuery, type PickerOption } from "@/functions/picker.function";

/*
 * The one way to choose a value in Oversight: a select-style trigger that opens a list with a
 * search field (HeroUI `Autocomplete`), whatever the length of the list. Never a raw `Select`
 * (`pnpm lint` fails on it). Type to filter (case and diacritic insensitive), arrow keys move, Esc
 * closes, "No matches" when nothing fits; RTL follows the document. The search input is 16px on
 * narrow screens so the page doesn't zoom, and the popover stays above the on-screen keyboard.
 */
export function Picker({
  label,
  options,
  value,
  onChange,
  className,
  description,
  errorMessage,
  isRequired,
  isOptional = false,
  isDisabled,
  isInvalid,
  chip = false,
  placeholder,
  emptyMessage,
  server,
}: {
  label: string;
  options: readonly PickerOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isRequired?: boolean;
  /** The field may be left empty: the label says "(optional)". */
  isOptional?: boolean;
  isDisabled?: boolean;
  isInvalid?: boolean;
  /**
   * A filter chip in a row of filters: no label above, the field itself reads "Label: value"
   * (the label still names the control for a screen reader). `"value"` is the same chip that
   * reads only the value ("20 per page"), for a control whose value names itself.
   */
  chip?: boolean | "value";
  /** What the closed field says while nothing is chosen. */
  placeholder?: string;
  /** What the list says when nothing fits the search, in place of "No matches". */
  emptyMessage?: ReactNode;
  /**
   * The options are the server's, a page at a time, narrowed by what is typed: the picker then
   * does not filter them itself (the server matched more than the label shows, a licence number
   * too), tells the caller what was typed, and offers "Load more" under the last option. The
   * caller keeps the chosen value's words in `selectedLabel` (it may no longer be in `options`).
   */
  server?: {
    onQuery: (typed: string) => void;
    /** The first page of this search is on its way. */
    loading?: boolean;
    hasMore?: boolean;
    loadingMore?: boolean;
    onLoadMore?: () => void;
    selectedLabel?: string;
  };
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const visible = useMemo(
    () => (server ? options : options.filter((o) => matchesQuery(o, query))),
    [options, query, server],
  );
  const selected =
    options.find((o) => o.id === value) ??
    (server?.selectedLabel && value !== null
      ? { id: value, label: server.selectedLabel }
      : undefined);
  return (
    <Autocomplete<object, "single">
      allowsEmptyCollection
      className={className ?? "w-full"}
      fullWidth
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired}
      placeholder={placeholder ?? t("oversight.picker.choose")}
      selectionMode="single"
      value={value}
      onChange={(k: Key | Key[] | null) =>
        onChange(k === null || Array.isArray(k) ? null : String(k))
      }
      onOpenChange={(open) => {
        if (open && query) {
          setQuery("");
          server?.onQuery("");
        }
      }}
    >
      <FieldLabel className={chip ? "sr-only" : undefined} optional={isOptional && !chip}>
        {label}
      </FieldLabel>
      <Autocomplete.Trigger className={chip ? "min-h-8 py-1 text-sm" : undefined}>
        <Autocomplete.Value className="min-w-0">
          {({ defaultChildren }) =>
            selected ? (
              <span className="block truncate">
                {chip === true
                  ? t("oversight.picker.chip", { label, value: selected.label })
                  : selected.label}
              </span>
            ) : (
              defaultChildren
            )
          }
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      {description ? <Description>{description}</Description> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
      {/* A select opens 4 px below its field, lined up with the field's start edge (ui.md "Where
          a menu opens"). */}
      <Autocomplete.Popover className="min-w-64" offset={4} placement="bottom start">
        <Autocomplete.Filter
          filter={server ? () => true : undefined}
          inputValue={query}
          onInputChange={(typed) => {
            setQuery(typed);
            server?.onQuery(typed);
          }}
        >
          <SearchField
            autoFocus
            aria-label={t("oversight.picker.searchLabel", { label })}
            variant="secondary"
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                className="text-base sm:text-sm"
                placeholder={t("oversight.picker.search")}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={label}
            className="max-h-80 overflow-y-auto"
            renderEmptyState={() => (
              <div className="px-3 py-2 text-sm text-muted" role="status">
                {server?.loading
                  ? t("oversight.state.loading")
                  : (emptyMessage ?? t("oversight.picker.noMatches"))}
              </div>
            )}
          >
            {visible.map((o) => (
              <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                {o.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
          {server?.hasMore ? (
            <div className="border-t border-separator p-1">
              <Button
                fullWidth
                isPending={server.loadingMore}
                size="sm"
                variant="ghost"
                onPress={server.onLoadMore}
              >
                {t("oversight.kit.table.loadMore")}
              </Button>
            </div>
          ) : null}
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
