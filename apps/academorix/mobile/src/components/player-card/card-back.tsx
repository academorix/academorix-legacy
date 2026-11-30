import type { PlayerCardView, SpecialCardBadge } from "@academorix/domain";
import { RotateCcw } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";
import { SportSurface } from "@/src/components/brand/sport-surface";
import { Icon } from "@/src/components/ui/icon";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import {
  PLAYER_TIER_KEY,
  SPECIAL_CARD_KEY,
  sportNameOf,
} from "@/src/functions/domain-labels.function";
import { useT } from "@/src/components/i18n/i18n";
import { pictogramOf } from "@/src/functions/sport-theme.function";

import { backRows } from "./card-back-rows";
import { useCardDress } from "./card-colours";
import type { ExtraBadge } from "./player-card";
import { SPECIAL_DESIGNS } from "./special-designs";

const TABULAR = { fontVariant: ["tabular-nums" as const] };

/**
 * The back of the player card: the same frame and ground as the front, then what the front only
 * hints at, row by row (every rated thing with its change since the last assessment and a bar
 * where the rating has a ceiling), the awards the card carries and what the rating is against.
 * It fills the box the front sets (`FlipCard` stacks them), and scrolls when a large text size
 * needs more room. Numbers come from the view model, so a junior's hidden numbers are not here
 * either: only the note that says why.
 */
export function CardBack({
  card,
  badges,
  extraBadges,
  note,
  large = false,
}: {
  card: PlayerCardView;
  badges?: readonly SpecialCardBadge[];
  extraBadges?: readonly ExtraBadge[];
  /** The academy's reason numbers are hidden ("Numbers show from age 10"), when they are. */
  note?: string | null;
  large?: boolean;
}) {
  const t = useT();
  const { colours: c, design, edgeWidth, edgeStyle } = useCardDress(card);
  const pictogram: PictoName = pictogramOf(card.pictogram);
  const rows = card.numbersHidden ? [] : backRows(card);
  const tierWord = card.tier ? t(PLAYER_TIER_KEY[card.tier]) : null;
  const held = [
    ...(extraBadges ?? []).map((b) => ({ key: b.key, label: b.label, icon: b.icon })),
    ...(badges ?? []).map((b) => ({
      key: b.kind,
      label: b.title ? `${t(SPECIAL_CARD_KEY[b.kind])} · ${b.title}` : t(SPECIAL_CARD_KEY[b.kind]),
      icon: SPECIAL_DESIGNS[b.kind].icon,
    })),
  ];

  return (
    <View
      accessible={false}
      className="flex-1 overflow-hidden rounded-md"
      style={{
        backgroundColor: c.ground,
        borderColor: c.edge,
        borderWidth: edgeWidth,
        borderStyle: edgeStyle,
        borderCurve: "continuous",
      }}
    >
      <SportSurface pattern={card.pattern} color={c.pattern} opacity={0.9} />
      {design?.innerRule ? (
        <View
          pointerEvents="none"
          className="absolute inset-1.5 rounded-sm"
          style={{ borderWidth: 1, borderColor: c.edge, opacity: 0.6 }}
        />
      ) : null}
      <ScrollView
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        contentContainerClassName={large ? "gap-5 p-7" : "gap-4 p-5"}
      >
        <View className="flex-row items-center gap-2">
          <Pictogram name={pictogram} size={20} rawColor={c.ink} />
          <Text
            numberOfLines={1}
            className="flex-1 font-body-semibold text-xs uppercase tracking-wider"
            style={{ color: c.ink, opacity: 0.75 }}
          >
            {sportNameOf(t, card.sportKey)}
            {card.season ? ` · ${card.season}` : ""}
          </Text>
          {tierWord ? (
            <Text className="font-body-bold text-xs uppercase" style={{ color: c.ink }}>
              {tierWord}
            </Text>
          ) : null}
        </View>

        <View>
          <Text
            numberOfLines={1}
            className={`font-heading-semibold ${large ? "text-2xl" : "text-xl"}`}
            style={{ color: c.ink }}
          >
            {card.athleteName}
          </Text>
          {card.group ? (
            <Text
              numberOfLines={1}
              className="font-body text-sm"
              style={{ color: c.ink, opacity: 0.7 }}
            >
              {card.group}
              {card.ratedAgainst && !card.numbersHidden
                ? ` · ${t("mobile.playerCard.card.ratedAgainst", { name: card.ratedAgainst })}`
                : ""}
            </Text>
          ) : null}
        </View>

        {note ? (
          <Text className="font-body text-sm" style={{ color: c.ink, opacity: 0.85 }}>
            {note}
          </Text>
        ) : rows.length === 0 ? (
          <Text className="font-body text-sm" style={{ color: c.ink, opacity: 0.85 }}>
            {t("mobile.playerCard.back.nothingRated")}
          </Text>
        ) : (
          <View className="gap-2.5">
            {rows.map((r) => (
              <View
                key={r.key}
                accessible
                accessibilityLabel={t("mobile.playerCard.back.rowA11y", {
                  label: r.label,
                  value: r.display,
                  change: r.best
                    ? t("mobile.playerCard.back.best")
                    : (r.change ?? t("mobile.playerCard.back.noChange")),
                })}
                className="gap-1"
              >
                <View className="flex-row items-baseline gap-2">
                  <Text
                    numberOfLines={1}
                    className="flex-1 font-body text-sm"
                    style={{ color: c.ink, opacity: 0.85 }}
                  >
                    {r.label}
                  </Text>
                  {r.best ? (
                    <Text className="font-body-bold text-[10px] uppercase" style={{ color: c.ink }}>
                      {t("mobile.playerCard.back.best")}
                    </Text>
                  ) : null}
                  {r.change ? (
                    <Text className="font-body text-xs" style={[TABULAR, { color: c.ink }]}>
                      {r.change}
                    </Text>
                  ) : null}
                  <Text className="font-display text-xl" style={[TABULAR, { color: c.ink }]}>
                    {r.display}
                  </Text>
                </View>
                {r.percent !== null ? (
                  <SpeedBars
                    value={r.percent}
                    color={c.edge}
                    height={5}
                    label={r.label}
                    showValue={false}
                  />
                ) : null}
              </View>
            ))}
          </View>
        )}

        {held.length ? (
          <View className="gap-1.5">
            <Text
              className="font-body-semibold text-xs uppercase tracking-wider"
              style={{ color: c.ink, opacity: 0.75 }}
            >
              {t("mobile.playerCard.back.awards")}
            </Text>
            {held.map((h) => (
              <View key={h.key} className="flex-row items-center gap-2">
                <Icon as={h.icon} size={14} rawColor={c.ink} />
                <Text
                  numberOfLines={2}
                  className="flex-1 font-body-semibold text-sm"
                  style={{ color: c.ink }}
                >
                  {h.label}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <View className="flex-row items-center gap-1.5">
          <Icon as={RotateCcw} size={12} rawColor={c.ink} />
          <Text className="font-body text-xs" style={{ color: c.ink, opacity: 0.7 }}>
            {t("mobile.playerCard.back.turnBack")}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
