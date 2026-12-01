import { Clock } from "@gravity-ui/icons";
import {
  Autocomplete,
  Chip,
  Description,
  FieldError,
  Label,
  ListBox,
  SearchField,
  type Key,
} from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { matchesQuery, type PickerOption } from "@/functions/picker.function";

/*
 * The one way to choose a value in the ops console: a select-style trigger that opens a list with a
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
  isDisabled,
  isInvalid,
  hideLabel,
}: {
  label: string;
  /** Keep the label for assistive tech only (a switch that fell back to the picker already shows it). */
  hideLabel?: boolean;
  options: readonly PickerOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isRequired?: boolean;
  isDisabled?: boolean;
  isInvalid?: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const visible = useMemo(() => options.filter((o) => matchesQuery(o, query)), [options, query]);
  const selected = options.find((o) => o.id === value);
  return (
    <Autocomplete<object, "single">
      allowsEmptyCollection
      className={className ?? "w-full"}
      fullWidth
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired}
      placeholder={t("ops.picker.choose")}
      selectionMode="single"
      value={value}
      onChange={(k: Key | Key[] | null) =>
        onChange(k === null || Array.isArray(k) ? null : String(k))
      }
      onOpenChange={(open) => {
        if (open && query) setQuery("");
      }}
    >
      <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      <Autocomplete.Trigger>
        <Autocomplete.Value>
          {({ defaultChildren }) =>
            selected ? <span className="truncate">{selected.label}</span> : defaultChildren
          }
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      {description ? <Description>{description}</Description> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
      <Autocomplete.Popover className="min-w-64">
        <Autocomplete.Filter inputValue={query} onInputChange={setQuery}>
          <SearchField
            autoFocus
            aria-label={t("ops.picker.searchLabel", { label })}
            variant="secondary"
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                className="type-body sm:type-small"
                placeholder={t("ops.picker.search")}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={label}
            className="max-h-80 overflow-y-auto"
            renderEmptyState={() => (
              <div className="px-3 py-2 type-small text-muted" role="status">
                {t("ops.picker.noMatches")}
              </div>
            )}
          >
            {visible.map((o) => (
              <ListBox.Item key={o.id} id={o.id} isDisabled={o.disabled} textValue={o.label}>
                {o.note ? (
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span>{o.label}</span>
                    {/* The reason an entry is greyed: an icon and words, never colour alone. */}
                    <span className="flex items-start gap-1 text-xs text-muted">
                      <Clock aria-hidden className="mt-0.5 size-3 shrink-0" />
                      <span>{o.note}</span>
                    </span>
                  </span>
                ) : (
                  o.label
                )}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}

/*
 * The same picker for several choices (ui.md "Several choices"): the chosen options show as chips in
 * the field, each option carries a check, the search field filters as you type. `value` keeps the
 * caller's order; `onChange` gets the chosen ids (the caller decides the order it stores).
 */
export function MultiPicker({
  label,
  options,
  value,
  onChange,
  className,
  description,
  isDisabled,
}: {
  label: string;
  options: readonly PickerOption[];
  value: readonly string[];
  onChange: (ids: string[]) => void;
  className?: string;
  description?: ReactNode;
  isDisabled?: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const visible = useMemo(() => options.filter((o) => matchesQuery(o, query)), [options, query]);
  const chosen = options.filter((o) => value.includes(o.id));
  return (
    <Autocomplete<object, "multiple">
      allowsEmptyCollection
      className={className ?? "w-full"}
      fullWidth
      isDisabled={isDisabled}
      placeholder={t("ops.picker.choose")}
      selectionMode="multiple"
      value={[...value]}
      onChange={(k: Key | Key[] | null) =>
        onChange(Array.isArray(k) ? k.map(String) : k === null ? [] : [String(k)])
      }
      onOpenChange={(open) => {
        if (open && query) setQuery("");
      }}
    >
      <Label>{label}</Label>
      <Autocomplete.Trigger>
        <Autocomplete.Value>
          {({ defaultChildren }) =>
            chosen.length > 0 ? (
              <span className="flex flex-wrap gap-1">
                {chosen.map((o) => (
                  <Chip key={o.id} size="sm" variant="soft">
                    {o.label}
                  </Chip>
                ))}
              </span>
            ) : (
              defaultChildren
            )
          }
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      {description ? <Description>{description}</Description> : null}
      <Autocomplete.Popover className="min-w-64">
        <Autocomplete.Filter inputValue={query} onInputChange={setQuery}>
          <SearchField
            autoFocus
            aria-label={t("ops.picker.searchLabel", { label })}
            variant="secondary"
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                className="text-base sm:text-sm"
                placeholder={t("ops.picker.search")}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={label}
            className="max-h-80 overflow-y-auto"
            renderEmptyState={() => (
              <div className="px-3 py-2 text-sm text-muted" role="status">
                {t("ops.picker.noMatches")}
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
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
