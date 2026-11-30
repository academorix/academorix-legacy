/*
 * HeroPoster: the deep programme-tone poster that opens a tab root or the first screen of a flow
 * (kit: `mk-hero`; the mobile look in cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md section 6: artwork,
 * the gradient exception). A night ground with the programme tone laid over it, a field of slanted
 * bars at the brand's 12 degree lean on the end side, an optional cut-out (a character, a photo)
 * on the end side, a small eyebrow, a two-line title and at most ONE primary (accent) action.
 *
 * Words arrive as props (the caller translates). Type is chalk in light and dark: the ground is
 * the same deep tone in both. Start and end logic throughout, so the poster mirrors in right-to-left
 * layouts (the bars lean the other way with `leanSkew`). The bars are decorative and hidden from
 * assistive tech; the cut-out is hidden too, so give a person's name somewhere else on the screen.
 * Given an `index` it wraps itself in `Rise` (it arrives in order with the rest of the screen).
 * Calm routes (safeguarding, medical, incident, deletion, security) never take it:
 * `calm-screens.test.ts` fails if one imports this file.
 */
import { Button } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { leanSkew } from "@/src/components/ui/lean";
import { Rise } from "@/src/components/ui/rise";
import { useScript } from "@/src/components/i18n/i18n";
import { arabicTextStyle } from "@/src/functions/typography.function";

/**
 * The slanted field: each bar is `end` from the end edge, `w` wide, at a chalk tint. All are
 * static class names. They bleed past the top and bottom (the poster clips them).
 */
const BARS = [
  { end: "end-0", w: "w-14", tint: "bg-chalk/5" },
  { end: "end-12", w: "w-5", tint: "bg-chalk/10" },
  { end: "end-[72px]", w: "w-2", tint: "bg-chalk/10" },
  { end: "end-24", w: "w-1", tint: "bg-chalk/15" },
] as const;

export interface HeroPosterAction {
  /** The words on the button; also its accessibility label unless `accessibilityLabel` is given. */
  label: string;
  onPress: () => void;
  testID: string;
  accessibilityLabel?: string;
}

export interface HeroPosterProps {
  /** A sport key or a programme name for the tone; none = the accent (academy-wide). */
  programme?: string | null | undefined;
  /** The small line above the title (a sport, a day, a team). */
  eyebrow?: string;
  /** The title, two lines at most. */
  title: string;
  /** The one primary (accent) action. A screen has one accent action: leave this out if it has one already. */
  action?: HeroPosterAction;
  /** A cut-out (character, photo) on the end side. Decorative. */
  cutout?: ReactNode;
  /** Position in the screen's arrival order: given, the poster rises in with `Rise`. */
  index?: number;
  className?: string;
  testID?: string;
}

export function HeroPoster({
  programme,
  eyebrow,
  title,
  action,
  cutout,
  index,
  className = "",
  testID,
}: HeroPosterProps) {
  const script = useScript();
  const { poster } = programmeTone(programme);
  const body = (
    <View testID={testID} className={`min-h-48 overflow-hidden rounded-xl bg-night ${className}`}>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={`absolute inset-0 ${poster}`}
      />
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute inset-0"
      >
        {BARS.map((b) => (
          <View
            key={b.end}
            className={`absolute inset-y-0 ${b.end} ${b.w} ${b.tint}`}
            style={{ transform: [{ skewX: leanSkew() }] }}
          />
        ))}
      </View>
      {cutout ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute bottom-0 end-3 top-4 w-2/5 items-end justify-end"
        >
          {cutout}
        </View>
      ) : null}
      <View className={`flex-1 justify-end gap-2 p-5 ${cutout ? "pe-[42%]" : "pe-16"}`}>
        {eyebrow ? (
          <Text
            numberOfLines={1}
            className="font-body-semibold text-xs uppercase tracking-wider text-chalk/80"
            style={arabicTextStyle(script)}
            maxFontSizeMultiplier={1.6}
          >
            {eyebrow}
          </Text>
        ) : null}
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          className="font-heading-bold text-[28px] uppercase leading-[30px] text-chalk"
          style={arabicTextStyle(script, 40)}
          maxFontSizeMultiplier={1.6}
        >
          {title}
        </Text>
        {action ? (
          <View className="mt-2 flex-row">
            <Button
              testID={action.testID}
              accessibilityLabel={action.accessibilityLabel ?? action.label}
              onPress={action.onPress}
              className="min-h-11"
            >
              <Button.Label className="font-body-semibold">{action.label}</Button.Label>
            </Button>
          </View>
        ) : null}
      </View>
    </View>
  );
  return index === undefined ? body : <Rise index={index}>{body}</Rise>;
}
