import { Description, Label, Spinner } from "heroui-native";
import { ComboBox, type ComboBoxOption } from "heroui-native-pro";
import { CircleAlert } from "lucide-react-native";
import { Text, View } from "react-native";

import { intlLocale } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";

import { Icon } from "./icon";
import { chosenPairs, listState, type ListState } from "./searchable-state";

/*
 * SearchableSelect — the one "pick a value from a list" control on mobile (apps/academorix/help/src/internal/standards/ui.md
 * "Choosing a value: always the searchable picker"; backlog M4). HeroUI Native Pro ComboBox: typing
 * filters (case and diacritic insensitive), "No matches" when nothing fits, a clear button when the
 * field is optional, the chosen label shows when closed. Screens use this, never a wrap of chips or
 * ComboBox directly, so the implementation changes in this one file.
 *
 * `multiple` picks several values (ComboBox `selectionMode="multiple"`): the list stays open while
 * items toggle, the input is only a search field, and the chosen labels show under it (joined for the
 * app language here, not by ComboBox.Value, whose "A, B and C" is English only). A chosen value
 * missing from `options` is kept (never dropped by the next change).
 *
 * `isLoading` / `isError` (the options' query state): the open list shows a spinner row or an
 * error row instead of the items, so a roster still loading or failed never reads "No matches"
 * (on a safeguarding form that would read as "this child is not on the roster").
 */
export interface SearchableOption {
  value: string;
  label: string;
  /** A muted second line (team, age group). */
  description?: string;
  /** Extra words that should match the search (a nickname, the team). */
  keywords?: string;
}

interface CommonProps {
  label: string;
  options: readonly SearchableOption[];
  placeholder?: string;
  description?: string;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  /** Show the clear button (default: when the field is optional). */
  clearable?: boolean;
  /** "top" when the field sits low on the screen, so the list stays above the keyboard. */
  placement?: "top" | "bottom";
  /** The options are still loading: a spinner row, not "No matches". */
  isLoading?: boolean;
  /** The options failed to load: an error row, not "No matches". */
  isError?: boolean;
}

interface SingleProps extends CommonProps {
  multiple?: false;
  /** The chosen option's value, or null. */
  value: string | null;
  onChange: (value: string | null) => void;
}

interface MultipleProps extends CommonProps {
  multiple: true;
  /** The chosen options' values, in the order they were picked. */
  value: readonly string[];
  onChange: (values: string[]) => void;
}

export function SearchableSelect(props: SingleProps | MultipleProps) {
  const t = useT();
  const {
    label,
    options,
    placeholder,
    description,
    isDisabled,
    isRequired,
    isInvalid,
    clearable = !isRequired,
    placement,
    isLoading,
    isError,
  } = props;
  const state = listState({ isLoading, isError });
  const toOption = (o: SearchableOption): ComboBoxOption => ({ value: o.value, label: o.label });

  const field = (
    <>
      <Label>{label}</Label>
      <ComboBox.Trigger>
        <ComboBox.InputGroup>
          <ComboBox.Input
            accessibilityLabel={label}
            className="text-base"
            placeholder={placeholder ?? t("mobile.picker.search")}
          />
          <ComboBox.Suffix>
            {clearable ? (
              <ComboBox.ClearButton accessibilityLabel={t("mobile.safety.session.clear")} />
            ) : null}
            <ComboBox.TriggerIndicator />
          </ComboBox.Suffix>
        </ComboBox.InputGroup>
      </ComboBox.Trigger>
      {props.multiple ? (
        <Text
          className={`font-body text-sm ${props.value.length ? "text-foreground" : "text-muted"}`}
        >
          {chosenText(options, props.value) ?? t("mobile.picker.noneChosen")}
        </Text>
      ) : null}
      <ComboBox.Portal>
        <ComboBox.Overlay />
        <ComboBox.Content placement={placement}>
          {state === "list" ? null : <ListStatus state={state} />}
          <ComboBox.List>
            {(state === "list" ? options : []).map((o) => (
              <ComboBox.Item
                key={o.value}
                label={o.label}
                textValue={o.keywords ? `${o.label} ${o.keywords}` : o.label}
                value={o.value}
              >
                <ComboBox.ItemLabel />
                {o.description ? (
                  <ComboBox.ItemDescription>{o.description}</ComboBox.ItemDescription>
                ) : null}
                <ComboBox.ItemIndicator />
              </ComboBox.Item>
            ))}
          </ComboBox.List>
          {state === "list" ? (
            <ComboBox.Empty>{t("mobile.picker.noMatches")}</ComboBox.Empty>
          ) : null}
        </ComboBox.Content>
      </ComboBox.Portal>
      {description ? <Description>{description}</Description> : null}
    </>
  );

  if (props.multiple) {
    const { value, onChange } = props;
    // Keep the caller's order (the order values were picked), not the list's, and every chosen
    // value even when it isn't in `options` (ComboBox toggles within this array, so it stays).
    const selected: ComboBoxOption[] = chosenPairs(options, value);
    return (
      <ComboBox
        selectionMode="multiple"
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        isRequired={isRequired}
        value={selected}
        onClear={() => onChange([])}
        onValueChange={(os: ComboBoxOption[]) =>
          onChange((os ?? []).flatMap((o) => (o ? [o.value] : [])))
        }
      >
        {field}
      </ComboBox>
    );
  }

  const { value, onChange } = props;
  const chosen = options.find((o) => o.value === value);
  return (
    <ComboBox
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired}
      value={chosen ? toOption(chosen) : undefined}
      onClear={() => onChange(null)}
      onValueChange={(o: ComboBoxOption) => onChange(o?.value ?? null)}
    >
      {field}
    </ComboBox>
  );
}

/**
 * The open list's status row while the options load or after they failed (shared with
 * SearchableMultiSelect). Announced politely; the icon is decoration, the words carry it.
 */
export function ListStatus({ state }: { state: Exclude<ListState, "list"> }) {
  const t = useT();
  const text = state === "loading" ? t("mobile.picker.loading") : t("mobile.picker.loadError");
  return (
    <View
      accessible
      accessibilityLabel={text}
      accessibilityLiveRegion="polite"
      accessibilityRole={state === "error" ? "alert" : "progressbar"}
      className="flex-row items-center gap-2 px-3 py-4"
    >
      {state === "loading" ? (
        <Spinner size="sm" />
      ) : (
        <Icon as={CircleAlert} size={16} color="danger" />
      )}
      <Text
        className={`flex-1 font-body text-sm ${state === "error" ? "text-danger" : "text-muted"}`}
      >
        {text}
      </Text>
    </View>
  );
}

/** The chosen labels as one phrase in the app language ("Omar and Lina"), or undefined. */
function chosenText(options: readonly SearchableOption[], values: readonly string[]) {
  const labels = values.flatMap((v) => options.find((o) => o.value === v)?.label ?? []);
  if (!labels.length) return undefined;
  return typeof Intl.ListFormat === "function"
    ? new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(labels)
    : labels.join(", ");
}
