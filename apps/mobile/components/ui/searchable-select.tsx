import { Description, Label } from "heroui-native";
import { ComboBox, type ComboBoxOption } from "heroui-native-pro";
import { Text } from "react-native";

import { intlLocale } from "@/lib/format";
import { useT } from "@/lib/i18n";

/*
 * SearchableSelect — the one "pick a value from a list" control on mobile (docs/standards/ui.md
 * "Choosing a value: always the searchable picker"; backlog M4). HeroUI Native Pro ComboBox: typing
 * filters (case and diacritic insensitive), "No matches" when nothing fits, a clear button when the
 * field is optional, the chosen label shows when closed. Screens use this, never a wrap of chips or
 * ComboBox directly, so the implementation changes in this one file.
 *
 * `multiple` picks several values (ComboBox `selectionMode="multiple"`): the list stays open while
 * items toggle, the input is only a search field, and the chosen labels show under it (joined for the
 * app language here, not by ComboBox.Value, whose "A, B and C" is English only).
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
  } = props;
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
          <ComboBox.List>
            {options.map((o) => (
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
          <ComboBox.Empty>{t("mobile.picker.noMatches")}</ComboBox.Empty>
        </ComboBox.Content>
      </ComboBox.Portal>
      {description ? <Description>{description}</Description> : null}
    </>
  );

  if (props.multiple) {
    const { value, onChange } = props;
    // Keep the caller's order (the order values were picked), not the list's.
    const selected = value.flatMap((v) => {
      const o = options.find((x) => x.value === v);
      return o ? [toOption(o)] : [];
    });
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

/** The chosen labels as one phrase in the app language ("Omar and Lina"), or undefined. */
function chosenText(options: readonly SearchableOption[], values: readonly string[]) {
  const labels = values.flatMap((v) => options.find((o) => o.value === v)?.label ?? []);
  if (!labels.length) return undefined;
  return typeof Intl.ListFormat === "function"
    ? new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(labels)
    : labels.join(", ");
}
