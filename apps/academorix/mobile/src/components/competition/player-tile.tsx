/*
 * PlayerTile and PadTile: the two touch targets of match mode.
 *
 * - `PlayerTile` is one player on the roster: their drawn character on the programme-toned kit tile
 *   (nobody is shown by photo or recognised by face), the shirt number and the name. It is a
 *   switch when the coach is choosing several (the starting eleven) and a button when one tap
 *   picks (who scored). The selected state is a check, the library's lit tint and the accessibility state
 *   (a `ToggleButton`), never only a colour.
 * - `PadTile` is one event on the pad: an icon over a word, 56 points tall. The one accent tile
 *   (We scored) is the screen's accent action; the rest sit on the surface.
 */
import { useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";
import type { LucideIcon } from "lucide-react-native";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { Face } from "@/src/components/ui/staff-avatar";
import * as Haptics from "@/src/functions/haptics.function";
import { memberText } from "@/src/functions/member-text.function";

/** First word and the last word of a full name, for the face's initials. */
export function nameParts(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.length > 1 ? parts[parts.length - 1]! : "" };
}

export function PlayerTile({
  athleteId,
  name,
  jersey,
  sportKey,
  selected,
  multi = false,
  disabled = false,
  onPress,
  testID,
}: {
  athleteId: string;
  name: string;
  jersey?: number | null;
  sportKey: string;
  /** Chosen (only shown when `multi`). */
  selected?: boolean;
  /** Several can be chosen: the tile is a switch. */
  multi?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { firstName, lastName } = nameParts(name);
  const chosen = multi && selected === true;
  const [tint] = useThemeColor(["accent-soft-foreground"]);
  return (
    <ToggleButton
      testID={testID}
      accessibilityRole={multi ? "switch" : "button"}
      accessibilityLabel={jersey != null ? `${name}, #${jersey}` : name}
      accessibilityState={multi ? { checked: chosen } : {}}
      isSelected={chosen}
      isDisabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className="h-auto min-h-14 grow basis-[46%] justify-start gap-2 rounded-lg px-2 py-1.5"
    >
      <Face
        kind="athlete"
        size="sm"
        firstName={firstName}
        lastName={lastName}
        seed={athleteId}
        sportKey={sportKey}
      />
      <View className="min-w-0 flex-1">
        <ToggleButton.Label
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className="font-body-medium text-sm"
        >
          {memberText(name)}
        </ToggleButton.Label>
        {jersey != null ? (
          <ToggleButton.Label
            maxFontSizeMultiplier={1.4}
            className="font-body text-xs"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {`#${jersey}`}
          </ToggleButton.Label>
        ) : null}
      </View>
      {chosen ? <Icon as={Check} size={18} rawColor={tint} strokeWidth={2.5} /> : null}
    </ToggleButton>
  );
}

export function PadTile({
  label,
  icon,
  onPress,
  primary = false,
  disabled = false,
  testID,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  /** The screen's one accent action. */
  primary?: boolean;
  disabled?: boolean;
  testID: string;
}) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      className={`min-h-16 grow basis-[30%] items-center justify-center gap-1 rounded-lg border px-2 py-2 ${
        primary ? "border-accent bg-accent" : "border-border bg-surface"
      }`}
    >
      <Icon as={icon} size={22} color={primary ? "accent-foreground" : "foreground"} />
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={1.4}
        className={`text-center font-body-semibold text-sm ${
          primary ? "text-accent-foreground" : "text-foreground"
        }`}
      >
        {label}
      </Text>
    </PressableScale>
  );
}
