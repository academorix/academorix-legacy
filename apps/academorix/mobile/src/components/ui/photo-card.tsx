import { stripBidiControls } from "@academorix/i18n";
/*
 * PhotoCard: a picture-first card, one pressable target, equal heights in a row
 * (kit: `mk-shot`; apps/academorix/help/src/internal/standards/ui.md 5g.2 "Pictures sit on a stage", 5e touch targets 44 pt).
 *
 * The stage on top (any ratio, default 16:9), then a title (two lines at most) and a subtitle (one
 * line). The text block keeps its two-line height even when the title is short, so cards side by
 * side in a strip or a grid are as tall as each other. The whole card is the single target: slots on
 * the picture and the text are not controls.
 */
import { PressableFeedback } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { MediaStage, type MediaRatio } from "@/src/components/ui/media-stage";
import type { Programme } from "@/src/functions/programme.function";

export interface PhotoCardProps {
  title: string;
  subtitle?: string;
  /** What the picture shows (the stage's image label). */
  pictureLabel: string;
  uri?: string | null | undefined;
  programme?: Programme | undefined;
  ratio?: MediaRatio;
  /** Darken the picture's top and bottom so a tag or caption on it stays readable. */
  scrim?: boolean;
  topStart?: ReactNode;
  topEnd?: ReactNode;
  bottomStart?: ReactNode;
  bottomEnd?: ReactNode;
  /** Makes the whole card the one pressable target. Absent = a plain, non-interactive card. */
  onPress?: () => void;
  /** Spoken name of the card as a control; defaults to the title and subtitle. */
  accessibilityLabel?: string;
  testID: string;
  /** Width and spacing from the parent (`w-[260px]`, `flex-1`). */
  className?: string;
}

export function PhotoCard({
  title,
  subtitle,
  pictureLabel,
  uri,
  programme,
  ratio = "16:9",
  scrim = false,
  topStart,
  topEnd,
  bottomStart,
  bottomEnd,
  onPress,
  accessibilityLabel,
  testID,
  className = "",
}: PhotoCardProps) {
  const body = (
    <>
      <MediaStage
        ratio={ratio}
        label={pictureLabel}
        uri={uri}
        programme={programme}
        scrim={scrim}
        topStart={topStart}
        topEnd={topEnd}
        bottomStart={bottomStart}
        bottomEnd={bottomEnd}
        testID={`${testID}.picture`}
      />
      <View className="gap-1 px-3.5 pb-3.5 pt-3">
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className="min-h-10 font-body-semibold text-base leading-5 text-foreground"
        >
          {title}
        </Text>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.4}
          className="min-h-[18px] font-body text-sm text-muted"
        >
          {subtitle ?? ""}
        </Text>
      </View>
    </>
  );
  const shell = `overflow-hidden rounded-lg border border-border bg-surface ${className}`;
  if (!onPress)
    return (
      <View testID={testID} className={shell}>
        {body}
      </View>
    );
  return (
    <PressableFeedback
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ?? stripBidiControls(subtitle ? `${title}, ${subtitle}` : title)
      }
      onPress={onPress}
      className={shell}
    >
      {body}
      {/* Last, so the wash also lies over the picture. */}
      <PressableFeedback.Highlight />
    </PressableFeedback>
  );
}
