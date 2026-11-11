import { Description, Label } from "heroui-native";
import { ComboBox, type ComboBoxOption } from "heroui-native-pro";

import { useT } from "@/lib/i18n";

/*
 * SearchableSelect — the one "pick a value from a list" control on mobile (docs/standards/ui.md
 * "Choosing a value: always the searchable picker"; backlog M4). HeroUI Native Pro ComboBox: typing
 * filters (case and diacritic insensitive), "No matches" when nothing fits, a clear button when the
 * field is optional, the chosen label shows when closed. Screens use this, never a wrap of chips or
 * ComboBox directly, so the implementation changes in this one file.
 */
export interface SearchableOption {
  value: string;
  label: string;
  /** A muted second line (team, age group). */
  description?: string;
  /** Extra words that should match the search (a nickname, the team). */
  keywords?: string;
}

export function SearchableSelect({
  label,
  options,
  value,
  onChange,
  placeholder,
  description,
  isDisabled,
  isRequired,
  isInvalid,
  clearable = !isRequired,
  placement,
}: {
  label: string;
  options: readonly SearchableOption[];
  /** The chosen option's value, or null. */
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  description?: string;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  /** Show the clear button (default: when the field is optional). */
  clearable?: boolean;
  /** "top" when the field sits low on the screen, so the list stays above the keyboard. */
  placement?: "top" | "bottom";
}) {
  const t = useT();
  const chosen = options.find((o) => o.value === value);
  const selected: ComboBoxOption = chosen
    ? { value: chosen.value, label: chosen.label }
    : undefined;
  return (
    <ComboBox
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired}
      value={selected}
      onClear={() => onChange(null)}
      onValueChange={(o: ComboBoxOption) => onChange(o?.value ?? null)}
    >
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
    </ComboBox>
  );
}
