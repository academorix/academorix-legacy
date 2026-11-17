/*
 * PlayerTile and PadTile: the two touch targets of match mode.
 *
 * - `PlayerTile` is one player on the roster: their drawn character on the programme-toned kit tile
 *   (nobody is shown by photo or recognised by face), the shirt number and the name. It is a
 *   switch when the coach is choosing several (the starting eleven) and a button when one tap
 *   picks (who scored). The selected state is a check, a border and the accessibility state, never
 *   only a colour.
 * - `PadTile` is one event on the pad: an icon over a word, 56 points tall. The one accent tile
 *   (We scored) is the screen's accent action; the rest sit on the surface.
 */
import type { LucideIcon } from "lucide-react-native";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { Face } from "@/components/ui/staff-avatar";
import * as Haptics from "@/lib/haptics";
import { memberText } from "@/lib/member-text";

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
  return (
    <PressableScale
      testID={testID}
      accessibilityRole={multi ? "switch" : "button"}
      accessibilityLabel={jersey != null ? `${name}, #${jersey}` : name}
      accessibilityState={multi ? { checked: chosen } : {}}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`min-h-14 grow basis-[46%] flex-row items-center gap-2 rounded-lg border px-2 py-1.5 ${
        chosen ? "border-accent bg-accent-soft" : "border-border bg-surface"
      }`}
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
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className="font-body-medium text-sm text-foreground"
        >
          {memberText(name)}
        </Text>
        {jersey != null ? (
          <Text
            maxFontSizeMultiplier={1.4}
            className="font-body text-xs text-muted"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {`#${jersey}`}
          </Text>
        ) : null}
      </View>
      {chosen ? <Icon as={Check} size={18} color="foreground" strokeWidth={2.5} /> : null}
    </PressableScale>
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
