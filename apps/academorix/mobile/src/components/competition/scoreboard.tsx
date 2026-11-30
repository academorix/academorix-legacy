/*
 * MatchScoreboard: the poster that opens match mode and the live score (kit: `mk-hero`, the live
 * chip of `mk-live`). A night ground with the sport's programme tone fading in from the top (the
 * stage ground of the kit, `ToneGround`), the team line, the live chip or the phase word, the
 * score in the display face and the clock. Chalk type in light and dark: the ground is the same
 * deep tone in both.
 *
 * Plain props, so the coach's match mode and the family's live score draw the same board. The
 * words arrive translated. The score is a number the log decides, so it never counts up: it just
 * shows the latest. The score always reads left to right (numerals), the board itself mirrors.
 * The only thing here that loops is the live pulse, which the kit limits to one per screen.
 */
import { Text, View } from "react-native";

import { LiveChip } from "@/src/components/ui/live-pulse";
import { ToneGround } from "@/src/components/ui/media-stage";
import { Rise } from "@/src/components/ui/rise";
import { useScript } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";
import { arabicTextStyle } from "@/src/functions/typography.function";

const TABULAR = { fontVariant: ["tabular-nums" as const] };

export interface MatchScoreboardProps {
  /** The sport key of the fixture: the board takes its programme tone. None = the academy accent. */
  sportKey?: string | null;
  /** The small line above the score: the team, or "team v opponent". */
  eyebrow: string;
  ours: number;
  theirs: number;
  /** The clock, "12:05", shown only while there is one to show. */
  clock?: string | null;
  /** The word for the phase ("Live", "Break", "Full time"). */
  phaseLabel: string;
  /** The match is live: the phase word becomes the live chip. */
  live?: boolean;
  /** What a screen reader says for the score ("Score: us 2, them 1"). */
  scoreA11y: string;
  /** What a screen reader says for the clock ("Minute 12"). */
  clockA11y?: string;
  /** A line under the clock (what waits to sync). */
  note?: string | null;
  /** Position in the screen's arrival order. */
  index?: number;
  testID?: string;
}

export function MatchScoreboard({
  sportKey,
  eyebrow,
  ours,
  theirs,
  clock,
  phaseLabel,
  live = false,
  scoreA11y,
  clockA11y,
  note,
  index,
  testID,
}: MatchScoreboardProps) {
  const script = useScript();
  const programme = sportKey ? programmeOf(sportKey) : undefined;
  const body = (
    <View testID={testID} className="min-h-48 overflow-hidden rounded-xl bg-night">
      <ToneGround programme={programme} />
      <View className="flex-1 items-center justify-center gap-3 p-5">
        <Text
          numberOfLines={1}
          className="font-body-semibold text-xs uppercase tracking-wider text-chalk/80"
          style={arabicTextStyle(script)}
          maxFontSizeMultiplier={1.6}
        >
          {eyebrow}
        </Text>
        <View
          accessible
          accessibilityLabel={scoreA11y}
          testID={testID ? `${testID}.score` : undefined}
          className="flex-row items-center gap-3"
          style={{ direction: "ltr" }}
        >
          <Text
            className="font-display text-[64px] leading-[68px] text-chalk"
            style={[TABULAR, { includeFontPadding: false }]}
            maxFontSizeMultiplier={1.4}
          >
            {String(ours)}
          </Text>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="h-1 w-5 bg-chalk/60"
          />
          <Text
            className="font-display text-[64px] leading-[68px] text-chalk"
            style={[TABULAR, { includeFontPadding: false }]}
            maxFontSizeMultiplier={1.4}
          >
            {String(theirs)}
          </Text>
        </View>
        <View className="flex-row items-center gap-3">
          {live ? (
            <LiveChip label={phaseLabel} testID={testID ? `${testID}.live` : undefined} />
          ) : (
            <View
              accessible
              accessibilityLabel={phaseLabel}
              className="rounded-full bg-chalk/15 px-2.5 py-1"
            >
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
                className="font-body-bold text-xs uppercase text-chalk"
              >
                {phaseLabel}
              </Text>
            </View>
          )}
          {clock ? (
            <Text
              accessibilityLabel={clockA11y ?? clock}
              className="font-body-semibold text-lg text-chalk"
              style={TABULAR}
              maxFontSizeMultiplier={1.4}
            >
              {clock}
            </Text>
          ) : null}
        </View>
        {note ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-center font-body text-xs text-chalk/80"
            maxFontSizeMultiplier={1.6}
          >
            {note}
          </Text>
        ) : null}
      </View>
    </View>
  );
  return index === undefined ? body : <Rise index={index}>{body}</Rise>;
}
