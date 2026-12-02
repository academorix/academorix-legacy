/*
 * AiPoster: the poster that opens an Academorix AI screen (the assistant sheet when it is ready, AI
 * permissions, connect, connected apps, usage). The mobile look in
 * cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md section 6, with the AI rule of apps/academorix/docs/src/internal/standards/ui.md
 * "Academorix AI": brand lime on night and slanted speed bars at the 12 degree lean, never purple,
 * never a sparkle, never the academy accent. The ground is night in light and dark alike (Volt is
 * the AI ink on Night), the bars are Volt at rising strength, and the AI mark sits on a surface
 * tile so it keeps its contrast in both themes. Chalk type.
 *
 * Words arrive as props; `titleKey` / `bodyKey` name the catalogue key a title or body came from, so
 * a key `legal-fallback.keys` lists is drawn marked (`FallbackText`, ACA-3020) while the string stays
 * the plain words. It carries no action: the one accent action of a screen stays where the
 * screen puts it. Start and end logic throughout, so it mirrors right to left (the bars lean the
 * other way with `leanSkew`). Given an `index` it rises in with the rest of the screen. Calm routes
 * never take it (none of the AI routes are calm).
 */
import { Text, View } from "react-native";

import { AiMark } from "@/src/components/ui/ai-mark";
import { FallbackText } from "@/src/components/ui/fallback-text";
import { leanSkew } from "@/src/components/ui/lean";
import { Rise } from "@/src/components/ui/rise";
import { useScript } from "@/src/components/i18n/i18n";
import { arabicTextStyle } from "@/src/functions/typography.function";

/** The slanted field on the end side: each bar `end` from the end edge, `w` wide, Volt at a strength. */
const BARS = [
  { end: "end-0", w: "w-14", tint: "bg-volt/10" },
  { end: "end-12", w: "w-5", tint: "bg-volt/20" },
  { end: "end-[72px]", w: "w-2", tint: "bg-volt/35" },
  { end: "end-24", w: "w-1", tint: "bg-volt/60" },
] as const;

export interface AiPosterProps {
  /** The small line above the title. */
  eyebrow?: string;
  /** The title, two lines at most. */
  title: string;
  /** The catalogue key `title` came from: drawn marked when it shows the approved English (ACA-3020). */
  titleKey?: string;
  /** One quiet line under the title. */
  body?: string;
  /** The catalogue key `body` came from: drawn marked when it shows the approved English (ACA-3020). */
  bodyKey?: string;
  /** Position in the screen's arrival order: given, the poster rises in with `Rise`. */
  index?: number;
  /** A shorter poster (a sheet that also holds a conversation). */
  compact?: boolean;
  testID?: string;
}

export function AiPoster({
  eyebrow,
  title,
  titleKey,
  body,
  bodyKey,
  index,
  compact = false,
  testID,
}: AiPosterProps) {
  const script = useScript();
  const poster = (
    <View
      testID={testID}
      className={`overflow-hidden rounded-xl bg-night ${compact ? "min-h-36" : "min-h-44"}`}
    >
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
      <View className="flex-1 justify-between gap-4 p-5 pe-16">
        <View className="size-11 items-center justify-center self-start rounded-xl bg-surface">
          <AiMark size={24} />
        </View>
        <View className="gap-1.5">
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
            className="font-heading-bold text-[26px] uppercase leading-[28px] text-chalk"
            style={arabicTextStyle(script, 38)}
            maxFontSizeMultiplier={1.6}
          >
            {titleKey ? <FallbackText k={titleKey} text={title} /> : title}
          </Text>
          {body ? (
            <Text
              className="font-body text-sm text-chalk/80"
              style={arabicTextStyle(script)}
              maxFontSizeMultiplier={1.6}
            >
              {bodyKey ? <FallbackText k={bodyKey} text={body} /> : body}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
  return index === undefined ? poster : <Rise index={index}>{poster}</Rise>;
}
