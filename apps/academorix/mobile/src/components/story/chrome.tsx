/*
 * The chrome of an always-dark picture screen (story viewer, story walkthrough, clip player): round
 * icon buttons, labelled chips, the segment bar and the quick-reaction row. Everything sits on a
 * fixed ink wash with chalk type, so it reads on any photo in light and dark. Every control is a
 * library `Button` (round icon button) or a `PressableScale` (role, label and test id required, 44 pt target); a state is always carried by a
 * glyph or a word as well as by colour. Presentational: the screens pass the words and the handlers.
 */
import type { LucideIcon } from "lucide-react-native";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { useChalk } from "@/src/components/story/dark";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";

/** A 44 pt round button with one glyph (close, more, sound, play). */
export function ChromeIconButton({
  icon,
  label,
  onPress,
  testID,
  mirror = false,
}: {
  icon: LucideIcon;
  /** Spoken name of the control. */
  label: string;
  onPress: () => void;
  testID: string;
  mirror?: boolean;
}) {
  const chalk = useChalk();
  // Library ghost button, flat; the always-dark scrim is its documented `Button.Background` layer.
  return (
    <Button
      isIconOnly
      variant="ghost"
      testID={testID}
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      className="size-11 min-h-11 min-w-11 rounded-full"
      background={<Button.Background className="rounded-full bg-black/50" />}
    >
      <Icon as={icon} size={22} rawColor={chalk} mirror={mirror} />
    </Button>
  );
}

/** A labelled pill: a glyph and a word (report, full screen, retry). */
export function ChromeChip({
  label,
  icon,
  onPress,
  testID,
}: {
  label: string;
  icon?: LucideIcon;
  onPress: () => void;
  testID: string;
}) {
  const chalk = useChalk();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      className="min-h-11 flex-row items-center justify-center gap-1.5 rounded-full border border-chalk/30 bg-ink/60 px-4"
    >
      {icon ? <Icon as={icon} size={16} rawColor={chalk} /> : null}
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        className="font-body-semibold text-sm text-chalk"
      >
        {label}
      </Text>
    </PressableScale>
  );
}

/**
 * One segment per story. Seen ones are full chalk, the one showing is the accent, the rest are a
 * faint chalk: told apart by position and by the spoken "Story 2 of 5" on the bar, never by
 * colour alone. Nothing here moves: the viewer does not advance on its own.
 */
export function StorySegments({
  count,
  current,
  label,
  testID,
}: {
  count: number;
  current: number;
  label: string;
  testID?: string;
}) {
  return (
    <View testID={testID} className="flex-row gap-1" accessible accessibilityLabel={label}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          className={`h-1 flex-1 rounded-full ${
            i < current ? "bg-chalk" : i === current ? "bg-accent" : "bg-chalk/30"
          }`}
        />
      ))}
    </View>
  );
}

/**
 * The quick reactions under a story: a row of emoji, mine marked by an accent ring and the
 * "selected" state (not by colour alone). Shown only where the server says the member can react.
 */
export function StoryReactions({
  emojis,
  mine,
  onPick,
  labelFor,
  testID,
}: {
  emojis: readonly string[];
  /** The emoji I already reacted with, if any. */
  mine: string | null;
  onPick: (emoji: string) => void;
  /** Spoken name of one emoji button ("React with X" / "Remove your X reaction"). */
  labelFor: (emoji: string, selected: boolean) => string;
  testID: string;
}) {
  return (
    <View testID={testID} className="flex-row items-center gap-2" accessibilityRole="toolbar">
      {emojis.map((emoji) => {
        const selected = mine === emoji;
        return (
          <PressableScale
            key={emoji}
            testID={`${testID}.${emoji}`}
            accessibilityRole="button"
            accessibilityLabel={labelFor(emoji, selected)}
            accessibilityState={{ selected }}
            hitSlop={4}
            onPress={() => onPick(emoji)}
            className={`size-11 items-center justify-center rounded-full bg-ink/55 ${
              selected ? "border-2 border-accent" : "border border-chalk/25"
            }`}
          >
            <Text className="text-2xl">{emoji}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}
