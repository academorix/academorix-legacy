import { Label, TagGroup } from "heroui-native";
import { Autocomplete, type AutocompleteOption } from "heroui-native-pro";
import { Text, View } from "react-native";

import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";

import { ListStatus } from "./searchable-select";
import { listState } from "./searchable-state";

/*
 * SearchableMultiSelect — pick several people (or things) from a list the server searches
 * (apps/academorix/help/src/internal/standards/ui.md "Choosing a value"; component map §3a, messages recipients). HeroUI Native
 * Pro `Autocomplete` in multiple mode: the trigger opens a popover whose search field drives
 * `search` (the caller passes it to its query, so the server decides who can be found), and the
 * chosen values show under the field as a HeroUI `TagGroup`, each with a remove button. Screens use
 * this, never Autocomplete or TagGroup directly, so the implementation changes in this one file.
 *
 * `options` are the current search results; `value` is what is chosen, with labels, so a choice
 * stays shown after the search moves on. The list is not filtered again here (the results are
 * already the server's answer to `search`). Every chosen value goes back to Autocomplete, which
 * toggles within that array, so a choice missing from the current results is never dropped.
 *
 * `isLoading` / `isError` (the search query's state): a spinner row or an error row replaces the
 * results, so a search still running or failed never reads "No matches".
 */
export interface MultiSelectOption {
  value: string;
  label: string;
  /** A muted second line (role, child). */
  description?: string;
  /** Screen-reader label for the row (defaults to the label). */
  accessibilityLabel?: string;
  testID?: string;
}

export interface MultiSelectChosen {
  value: string;
  label: string;
}

interface Props {
  label: string;
  options: readonly MultiSelectOption[];
  /** The chosen values, in the order they were picked. */
  value: readonly MultiSelectChosen[];
  /** The chosen values after a pick or a removal, in order. */
  onChange: (values: string[]) => void;
  /** Controlled search text; the caller runs the search. */
  search: string;
  onSearchChange: (q: string) => void;
  /** Shown on the closed field and in the search input. */
  searchPlaceholder: string;
  /** Screen-reader label for the field and its search input. */
  searchLabel: string;
  /** Screen-reader label for a chosen value's remove button. */
  removeLabel: (label: string) => string;
  /** testID on the field (tapping it opens the search). */
  testID?: string;
  isDisabled?: boolean;
  isInvalid?: boolean;
  /** The search is running and has no results yet: a spinner row, not "No matches". */
  isLoading?: boolean;
  /** The search failed: an error row, not "No matches". */
  isError?: boolean;
}

/** Server-searched results are shown as given. */
const showAll = () => true;

export function SearchableMultiSelect({
  label,
  options,
  value,
  onChange,
  search,
  onSearchChange,
  searchPlaceholder,
  searchLabel,
  removeLabel,
  testID,
  isDisabled,
  isInvalid,
  isLoading,
  isError,
}: Props) {
  const t = useT();
  const state = listState({ isLoading, isError });
  const change = (values: string[]) => {
    void Haptics.selectionAsync();
    onChange(values);
  };

  return (
    <View className="gap-2">
      <Autocomplete
        selectionMode="multiple"
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        value={value.map((v): AutocompleteOption => ({ value: v.value, label: v.label }))}
        onValueChange={(os: AutocompleteOption[]) =>
          change((os ?? []).flatMap((o) => (o ? [o.value] : [])))
        }
        inputValue={search}
        onInputChange={onSearchChange}
        filter={showAll}
      >
        <Label>{label}</Label>
        <Autocomplete.Trigger testID={testID} accessibilityLabel={searchLabel}>
          {/* The chosen values show as tags below, so the field always reads as a search. */}
          <Text className="flex-1 font-body text-base text-muted" numberOfLines={1}>
            {searchPlaceholder}
          </Text>
          <Autocomplete.TriggerIndicator />
        </Autocomplete.Trigger>
        <Autocomplete.Portal>
          <Autocomplete.Overlay />
          <Autocomplete.Content presentation="popover" width="trigger">
            <Autocomplete.SearchField
              placeholder={searchPlaceholder}
              inputProps={{
                accessibilityLabel: searchLabel,
                className: "font-body text-base",
                testID: testID ? `${testID}.input` : undefined,
              }}
            />
            {state === "list" ? null : <ListStatus state={state} />}
            <Autocomplete.List>
              {(state === "list" ? options : []).map((o) => (
                <Autocomplete.Item
                  key={o.value}
                  value={o.value}
                  label={o.label}
                  accessibilityLabel={o.accessibilityLabel ?? o.label}
                  testID={o.testID}
                >
                  <View className="flex-1 gap-0.5">
                    <Autocomplete.ItemLabel className="font-body-semibold" />
                    {o.description ? (
                      <Autocomplete.ItemDescription>{o.description}</Autocomplete.ItemDescription>
                    ) : null}
                  </View>
                  <Autocomplete.ItemIndicator />
                </Autocomplete.Item>
              ))}
            </Autocomplete.List>
            {state === "list" ? (
              <Autocomplete.Empty>{t("mobile.picker.noMatches")}</Autocomplete.Empty>
            ) : null}
          </Autocomplete.Content>
        </Autocomplete.Portal>
      </Autocomplete>
      {value.length ? (
        <TagGroup
          size="md"
          isDisabled={isDisabled}
          onRemove={(keys) => change(value.flatMap((v) => (keys.has(v.value) ? [] : [v.value])))}
        >
          <TagGroup.List>
            {value.map((v) => (
              <TagGroup.Item key={v.value} id={v.value}>
                <TagGroup.ItemLabel className="font-body-semibold">{v.label}</TagGroup.ItemLabel>
                <TagGroup.ItemRemoveButton
                  accessibilityLabel={removeLabel(v.label)}
                  aria-label={removeLabel(v.label)}
                  hitSlop={8}
                />
              </TagGroup.Item>
            ))}
          </TagGroup.List>
        </TagGroup>
      ) : null}
    </View>
  );
}
