/*
 * Story stickers (ACA-699, FA-12b). Two presentational pieces for the always-dark story screens:
 *
 * - `StickerLayer` draws a story's stickers over its photo or clip. A place is a share of the stage
 *   (0..1 from the start edge and the top), so `start` mirrors it on its own in a right-to-left
 *   language. The layer is decorative to touch (`pointerEvents="none"`) but speaks: each sticker
 *   has a label, so a screen reader hears "Sticker: Match day" or "Score sticker: 3 to 1".
 * - `StickerPicker` is the composer's tray: the fixed emoji list, the coded label words (worded
 *   here in the member's language) and a score with two steppers. It hands back a
 *   `CommunityStickerDraft` placed at the stage's centre; the server clamps and checks every one.
 *
 * Every sticker is coded, never free text, so nothing here can carry a name or a contact detail
 * (the opponent is never named on a score). Chrome is the fixed ink / chalk pair from dark.tsx.
 */
import {
  COMMUNITY_SCORE_MAX,
  COMMUNITY_STICKER_EMOJI,
  COMMUNITY_STICKER_LABELS,
  COMMUNITY_STICKER_MAX,
  type CommunityStickerDraft,
  type CommunityStickerLabel,
  type CommunityStorySticker,
} from "@academorix/api";
import { Minus, Plus } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useChalk } from "@/src/components/story/dark";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { formatNumber } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

type T = ReturnType<typeof useI18n>["t"];

const LABEL_KEY = {
  match_day: "mobile.community.sticker.label.matchDay",
  training_day: "mobile.community.sticker.label.trainingDay",
  well_done: "mobile.community.sticker.label.wellDone",
  new_skill: "mobile.community.sticker.label.newSkill",
  team_spirit: "mobile.community.sticker.label.teamSpirit",
  personal_best: "mobile.community.sticker.label.personalBest",
  see_you_there: "mobile.community.sticker.label.seeYouThere",
  thank_you: "mobile.community.sticker.label.thankYou",
} as const satisfies Record<CommunityStickerLabel, string>;

/** The member's words for a coded label sticker. */
export function stickerLabelText(t: T, label: CommunityStickerLabel): string {
  return t(LABEL_KEY[label]);
}

/** What a screen reader says for one sticker. */
export function stickerSpoken(
  t: T,
  s: Pick<CommunityStorySticker, "kind" | "emoji" | "label" | "ours" | "theirs">,
): string {
  if (s.kind === "score")
    return t("mobile.community.sticker.scoreSpoken", {
      ours: formatNumber(s.ours ?? 0),
      theirs: formatNumber(s.theirs ?? 0),
    });
  if (s.kind === "label" && s.label)
    return t("mobile.community.sticker.spoken", { what: stickerLabelText(t, s.label) });
  return t("mobile.community.sticker.spoken", { what: s.emoji ?? "" });
}

/** One sticker's face, shared by the layer and the picker. */
function StickerFace({
  sticker,
}: {
  sticker: Pick<CommunityStorySticker, "kind" | "emoji" | "label" | "ours" | "theirs">;
}) {
  const { t } = useI18n();
  if (sticker.kind === "emoji")
    return (
      <Text maxFontSizeMultiplier={1.2} className="text-4xl">
        {sticker.emoji}
      </Text>
    );
  if (sticker.kind === "label" && sticker.label)
    return (
      <View className="rounded-xl border border-chalk/30 bg-ink/70 px-3 py-1.5">
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          className="font-heading-bold text-base text-chalk"
        >
          {stickerLabelText(t, sticker.label)}
        </Text>
      </View>
    );
  return (
    <View className="flex-row items-center gap-2 rounded-xl border border-chalk/30 bg-ink/70 px-3 py-1.5">
      <Text maxFontSizeMultiplier={1.3} className="font-heading-bold text-xl text-chalk">
        {formatNumber(sticker.ours ?? 0)}
      </Text>
      <Text maxFontSizeMultiplier={1.3} className="font-body text-base text-chalk/70">
        {t("mobile.community.sticker.scoreSeparator")}
      </Text>
      <Text maxFontSizeMultiplier={1.3} className="font-heading-bold text-xl text-chalk">
        {formatNumber(sticker.theirs ?? 0)}
      </Text>
    </View>
  );
}

/** A story's stickers over its photo or clip. Put it inside the stage, after the media. */
export function StickerLayer({
  stickers,
  testID = "story.stickers",
}: {
  stickers: readonly CommunityStorySticker[] | undefined;
  testID?: string;
}) {
  const { t } = useI18n();
  if (!stickers?.length) return null;
  return (
    <View testID={testID} pointerEvents="none" className="absolute inset-0">
      {stickers.map((s, i) => (
        <View
          key={i}
          testID={`${testID}.${i}`}
          accessible
          accessibilityLabel={stickerSpoken(t, s)}
          style={{
            position: "absolute",
            start: `${s.x * 100}%`,
            top: `${s.y * 100}%`,
            transform: [
              { translateX: "-50%" },
              { translateY: "-50%" },
              { rotate: `${s.rotation}deg` },
              { scale: s.scale },
            ],
          }}
        >
          <StickerFace sticker={s} />
        </View>
      ))}
    </View>
  );
}

/** A round 44 pt stepper button on the ink wash. */
function Stepper({
  icon,
  label,
  onPress,
  disabled,
  testID,
}: {
  icon: typeof Plus;
  label: string;
  onPress: () => void;
  disabled: boolean;
  testID: string;
}) {
  const chalk = useChalk();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      className={`size-11 items-center justify-center rounded-full border border-chalk/30 bg-ink/60 ${
        disabled ? "opacity-40" : ""
      }`}
    >
      <Icon as={icon} size={18} rawColor={chalk} />
    </PressableScale>
  );
}

/**
 * The composer's sticker tray. `count` is how many the story already has; at the limit every
 * choice is disabled and the reason is spoken. `onAdd` gets a draft placed at the centre.
 */
export function StickerPicker({
  count,
  onAdd,
  testID = "story.stickerPicker",
}: {
  count: number;
  onAdd: (draft: CommunityStickerDraft) => void;
  testID?: string;
}) {
  const { t } = useI18n();
  const [ours, setOurs] = useState(0);
  const [theirs, setTheirs] = useState(0);
  const full = count >= COMMUNITY_STICKER_MAX;
  const fullReason = t("mobile.community.sticker.full", {
    max: formatNumber(COMMUNITY_STICKER_MAX),
  });
  const centre = { x: 0.5, y: 0.5 } as const;
  const step = (n: number, d: number) => Math.min(COMMUNITY_SCORE_MAX, Math.max(0, n + d));

  return (
    <View testID={testID} className="gap-3">
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.4}
        className="font-heading-semibold text-base text-chalk"
      >
        {t("mobile.community.sticker.title")}
      </Text>
      {full ? (
        <Text maxFontSizeMultiplier={1.4} className="font-body text-sm text-chalk/80">
          {fullReason}
        </Text>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2"
      >
        {COMMUNITY_STICKER_EMOJI.map((emoji) => (
          <PressableScale
            key={emoji}
            testID={`${testID}.emoji.${emoji}`}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.community.sticker.add", { what: emoji })}
            disabled={full}
            disabledReason={fullReason}
            onPress={() => onAdd({ kind: "emoji", emoji, ...centre })}
            className={`size-12 items-center justify-center rounded-full bg-ink/60 ${full ? "opacity-40" : ""}`}
          >
            <Text maxFontSizeMultiplier={1.2} className="text-2xl">
              {emoji}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>

      <View className="flex-row flex-wrap gap-2">
        {COMMUNITY_STICKER_LABELS.map((label) => (
          <PressableScale
            key={label}
            testID={`${testID}.label.${label}`}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.community.sticker.add", {
              what: stickerLabelText(t, label),
            })}
            disabled={full}
            disabledReason={fullReason}
            onPress={() => onAdd({ kind: "label", label, ...centre })}
            className={full ? "opacity-40" : ""}
          >
            <StickerFace
              sticker={{ kind: "label", label, emoji: null, ours: null, theirs: null }}
            />
          </PressableScale>
        ))}
      </View>

      <View className="flex-row flex-wrap items-center gap-2">
        <Stepper
          icon={Minus}
          label={t("mobile.community.sticker.oursLess")}
          disabled={ours <= 0}
          onPress={() => setOurs((n) => step(n, -1))}
          testID={`${testID}.ours.less`}
        />
        <Stepper
          icon={Plus}
          label={t("mobile.community.sticker.oursMore")}
          disabled={ours >= COMMUNITY_SCORE_MAX}
          onPress={() => setOurs((n) => step(n, 1))}
          testID={`${testID}.ours.more`}
        />
        <PressableScale
          testID={`${testID}.score`}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.sticker.add", {
            what: stickerSpoken(t, { kind: "score", emoji: null, label: null, ours, theirs }),
          })}
          disabled={full}
          disabledReason={fullReason}
          onPress={() => onAdd({ kind: "score", ours, theirs, ...centre })}
          className={full ? "opacity-40" : ""}
        >
          <StickerFace sticker={{ kind: "score", emoji: null, label: null, ours, theirs }} />
        </PressableScale>
        <Stepper
          icon={Minus}
          label={t("mobile.community.sticker.theirsLess")}
          disabled={theirs <= 0}
          onPress={() => setTheirs((n) => step(n, -1))}
          testID={`${testID}.theirs.less`}
        />
        <Stepper
          icon={Plus}
          label={t("mobile.community.sticker.theirsMore")}
          disabled={theirs >= COMMUNITY_SCORE_MAX}
          onPress={() => setTheirs((n) => step(n, 1))}
          testID={`${testID}.theirs.more`}
        />
      </View>
    </View>
  );
}
