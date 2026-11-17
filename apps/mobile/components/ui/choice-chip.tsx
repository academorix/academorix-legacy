import { useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";
import { Check, type LucideIcon } from "lucide-react-native";
import { Text } from "react-native";

import { Icon } from "@/components/ui/icon";
import * as Haptics from "@/lib/haptics";
import { useReducedMotion } from "@/lib/motion";

import {
  choiceA11yState,
  choiceHapticOnPress,
  choiceHint,
  choiceSpokenLabel,
  type ChoiceRole,
  choiceRole,
} from "./choice-chip-model";

export type ChoiceChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** A leading icon. When the chip is selected (tint look) the check mark takes its place. */
  icon?: LucideIcon;
  /** A count after the label ("Late 3"); read out as part of the label. */
  count?: number;
  disabled?: boolean;
  /** Why it cannot be chosen now; read as the accessibility hint while `disabled`. */
  disabledReason?: string;
  /** The chip is busy (a save in flight); read out in its state. */
  busy?: boolean;
  /** "radio" (default), "checkbox", "tab" or "button". See `choiceRole`. */
  role?: ChoiceRole;
  /** One of several that can be on at once: shorthand for `role="checkbox"`. */
  multiple?: boolean;
  /** Test id (spec 050 naming). Optional only so the older importers compile; pass one. */
  testID?: string;
  /** What the screen reader says when it differs from the label. */
  accessibilityLabel?: string;
  /**
   * "tint" (default): accent tint, stronger edge and a check mark (ui.md 5e "Selected"). "inverse":
   * the chip turns to the foreground colour and carries no mark; the filter rows keep it so volt
   * stays for the one primary action.
   */
  appearance?: "tint" | "inverse";
  /**
   * "chip" (default): 28 px tall with `hitSlop` to a 44 pt target, so chips in a row match (ui.md
   * 5f "One size per row"). "touch": 44 px tall, for pickers that were hand-built at that height.
   * "fit": the library's small button height, for the filter rows.
   */
  size?: "chip" | "touch" | "fit";
  /** "pill" (default) or "soft" (a medium radius, for pickers that were hand-built with one). */
  shape?: "pill" | "soft";
};

const SIZE_CLASS = {
  chip: "h-7 min-h-0 gap-1.5 py-0",
  touch: "min-h-11 gap-1.5 py-0",
  fit: "",
} as const;

const PAD_CLASS = {
  "chip.pill": "px-3",
  "chip.soft": "px-3",
  "touch.pill": "px-4",
  "touch.soft": "px-3",
  "fit.pill": "px-3.5",
  "fit.soft": "px-3.5",
} as const;

// 28 px chip + 8 + 8 = 44 pt target.
const HIT_SLOP = {
  chip: { top: 8, bottom: 8, left: 4, right: 4 },
  touch: undefined,
  fit: 4,
} as const;

/**
 * One selectable chip on HeroUI Pro `ToggleButton`: sheet-form pickers (reason, destination,
 * size), filters and small tab rows. Selected takes the accent tint, a stronger edge and a check
 * mark, and the state is announced: colour is never the only signal. Disabled is the library's
 * 50 % opacity with `disabledReason` as the hint. The ToggleButton's own animation is switched
 * off under reduced motion. Controlled: the caller owns `selected`.
 */
export function ChoiceChip({
  label,
  selected,
  onPress,
  icon,
  count,
  disabled,
  disabledReason,
  busy,
  role,
  multiple,
  testID,
  accessibilityLabel,
  appearance = "tint",
  size = "chip",
  shape = "pill",
}: ChoiceChipProps) {
  const [tint, tintForeground, surface, foreground, background] = useThemeColor([
    "accent-soft",
    "accent-soft-foreground",
    "surface",
    "foreground",
    "background",
  ]);
  const reduced = useReducedMotion();
  const r = choiceRole(multiple, role);
  const inverse = appearance === "inverse";
  const on = inverse ? foreground : tint;
  const edge = selected ? (inverse ? "border-foreground" : "border-accent") : "border-border";
  const text = selected
    ? inverse
      ? "text-background"
      : "text-accent-soft-foreground"
    : "text-foreground";
  const mark = selected && !inverse ? Check : icon;
  const markColor = selected ? (inverse ? background : tintForeground) : foreground;
  return (
    <ToggleButton
      testID={testID}
      size="sm"
      isSelected={selected}
      isDisabled={disabled}
      selectedColor={on}
      unselectedColor={surface}
      animation={reduced ? "disable-all" : undefined}
      accessibilityRole={r}
      accessibilityState={choiceA11yState({ role: r, selected, disabled, busy })}
      accessibilityLabel={choiceSpokenLabel({ label, count, accessibilityLabel })}
      accessibilityHint={choiceHint(disabled, disabledReason)}
      hitSlop={HIT_SLOP[size]}
      onPress={() => {
        if (choiceHapticOnPress(r, selected)) void Haptics.selectionAsync();
        onPress();
      }}
      className={`${SIZE_CLASS[size]} ${PAD_CLASS[`${size}.${shape}`]} border ${
        shape === "pill" ? "rounded-full" : "rounded-md"
      } ${edge}`}
    >
      {mark ? (
        <Icon
          as={mark}
          size={14}
          rawColor={markColor}
          strokeWidth={mark === Check ? 2.5 : undefined}
        />
      ) : null}
      <ToggleButton.Label className={`font-body-semibold text-sm ${text}`}>
        {label}
      </ToggleButton.Label>
      {count !== undefined ? (
        <Text className={`font-body text-xs ${selected && !inverse ? text : "text-muted"}`}>
          {count}
        </Text>
      ) : null}
    </ToggleButton>
  );
}
