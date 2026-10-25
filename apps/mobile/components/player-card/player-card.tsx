import { tierFrame, beltSwatch, type TierFrameColors } from "@academorix/brand/card-frames";
import {
  tierHasSheen,
  type CardPortrait as Portrait,
  type CardStat,
  type PlayerCardView,
  type SpecialCardBadge,
} from "@academorix/domain";
import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Svg, { Polygon } from "react-native-svg";
import { useUniwind } from "uniwind";

import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { SportSurface } from "@/components/brand/sport-surface";
import { Icon } from "@/components/ui/icon";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { PLAYER_TIER_KEY, SPECIAL_CARD_KEY, sportNameOf } from "@/lib/domain-labels";
import { useT } from "@/lib/i18n";
import { pictogramOf } from "@/lib/sport-theme";

import { CardPortrait } from "./card-portrait";
import { EliteSheen } from "./elite-sheen";
import { SPECIAL_DESIGNS } from "./special-designs";

/**
 * The sport-dynamic player card. One component for every sport: the layout, stats and tier
 * come from `buildPlayerCard()` (which reads `SportConfig.card`); this file only switches on
 * `card.layout`, never on a sport's name. The tier sets the frame (brand palette only); the
 * sport sets the surface pattern and pictogram. Numbers are tabular; the tier is always
 * written out, so colour is never the only signal.
 *
 * - Elite (`diamond`) carries an animated sheen (Skia; still under reduced motion).
 * - A special card (`card.special`) swaps the frame for that kind's design and adds a ribbon.
 * - `card.numbersHidden` (the academy's junior setting): the headline becomes the tier
 *   emblem and the stat block is gone — the view model has no numbers left to show.
 * - `portrait` (already consent-checked by the server): cut-out, masked photo or silhouette.
 */
export function PlayerCard({
  card,
  compact = false,
  footer,
  portrait,
  badges,
  extraBadges,
  size = "regular",
}: {
  card: PlayerCardView;
  /** History thumbnails: headline only. */
  compact?: boolean;
  footer?: ReactNode;
  /** Omit for no portrait slot (history thumbnails, the console preview). */
  portrait?: Portrait;
  /** Special cards the athlete holds, as badges under the name. */
  badges?: readonly SpecialCardBadge[];
  /** Other earned badges beside the special cards (e.g. "Goal achieved ×2"). */
  extraBadges?: readonly ExtraBadge[];
  /** `large` on wide screens (tablets). */
  size?: "regular" | "large";
}) {
  const { theme } = useUniwind();
  const t = useT();
  const frame = tierFrame(card.tier);
  const design = card.special ? SPECIAL_DESIGNS[card.special.kind] : null;
  const c = design ? design.colors : theme === "dark" ? frame.dark : frame.light;
  const pictogram: PictoName = pictogramOf(card.pictogram);
  const large = size === "large" && !compact;
  const tierWord = card.tier ? t(PLAYER_TIER_KEY[card.tier]) : null;

  return (
    <View
      accessible
      accessibilityRole="summary"
      accessibilityLabel={card.summary}
      className="overflow-hidden rounded-md"
      style={{
        backgroundColor: c.ground,
        borderColor: c.edge,
        borderWidth: design ? design.edgeWidth : frame.edgeWidth,
        borderStyle: design?.edgeStyle ?? "solid",
        borderCurve: "continuous",
      }}
    >
      <SportSurface pattern={card.pattern} color={c.pattern} opacity={0.9} />
      {tierHasSheen(card.tier) && !compact ? <EliteSheen /> : null}
      {design?.innerRule ? (
        <View
          pointerEvents="none"
          className="absolute inset-1.5 rounded-sm"
          style={{ borderWidth: 1, borderColor: c.edge, opacity: 0.6 }}
        />
      ) : null}
      <View className={compact ? "gap-2 p-3" : large ? "gap-5 p-7" : "gap-4 p-5"}>
        {card.special ? <SpecialRibbon special={card.special} c={c} compact={compact} /> : null}
        <View className="flex-row items-center gap-2">
          <Pictogram name={pictogram} size={compact ? 16 : 20} rawColor={c.ink} />
          <Text
            numberOfLines={1}
            className="flex-1 font-body-semibold text-xs uppercase tracking-wider"
            style={{ color: c.ink, opacity: 0.75 }}
          >
            {sportNameOf(t, card.sportKey)}
            {card.season ? ` · ${card.season}` : ""}
          </Text>
          <Notches count={frame.notches} color={c.edge} />
          {tierWord ? (
            <Text className="font-body-bold text-xs uppercase" style={{ color: c.ink }}>
              {tierWord}
            </Text>
          ) : null}
        </View>

        <View className="flex-row items-end gap-3">
          <View className="flex-1 gap-1">
            <Hero card={card} c={c} compact={compact} large={large} />
            {card.ratedAgainst && !card.numbersHidden && !compact ? (
              <Small c={c}>
                {t("mobile.playerCard.card.ratedAgainst", { name: card.ratedAgainst })}
              </Small>
            ) : null}
          </View>
          {portrait && !compact ? <CardPortrait portrait={portrait} c={c} large={large} /> : null}
        </View>

        {compact || card.numbersHidden ? null : <Details card={card} c={c} />}

        <View className="gap-2">
          <View>
            <Text
              numberOfLines={1}
              className={`font-heading-semibold ${compact ? "text-sm" : large ? "text-2xl" : "text-xl"}`}
              style={{ color: c.ink }}
            >
              {card.athleteName}
            </Text>
            {card.group && !compact ? (
              <Text
                numberOfLines={1}
                className="font-body text-sm"
                style={{ color: c.ink, opacity: 0.7 }}
              >
                {card.group}
              </Text>
            ) : null}
          </View>
          {(badges?.length || extraBadges?.length) && !compact ? (
            <Badges badges={badges ?? []} extra={extraBadges ?? []} c={c} />
          ) : null}
        </View>
        {footer}
      </View>
    </View>
  );
}

/** The special card's ribbon: emblem, kind and what it was for ("vs Al Riffa"). */
function SpecialRibbon({
  special,
  c,
  compact,
}: {
  special: SpecialCardBadge;
  c: TierFrameColors;
  compact: boolean;
}) {
  const t = useT();
  const design = SPECIAL_DESIGNS[special.kind];
  return (
    <View
      className="-mx-1 flex-row items-center gap-2 rounded-sm px-2.5 py-1.5"
      style={{ backgroundColor: c.edge }}
    >
      <Icon as={design.icon} size={compact ? 12 : 16} rawColor={c.ground} />
      <Text
        numberOfLines={1}
        className={`flex-1 font-body-bold uppercase tracking-wider ${compact ? "text-[10px]" : "text-xs"}`}
        style={{ color: c.ground }}
      >
        {t(SPECIAL_CARD_KEY[special.kind])}
        {special.title && !compact ? ` · ${special.title}` : ""}
      </Text>
    </View>
  );
}

/** A badge that isn't a special card: its own icon and label. */
export interface ExtraBadge {
  key: string;
  label: string;
  icon: LucideIcon;
}

/** Special cards held, as small outlined badges (kind only — they're the card's "badges"). */
function Badges({
  badges,
  extra,
  c,
}: {
  badges: readonly SpecialCardBadge[];
  extra: readonly ExtraBadge[];
  c: TierFrameColors;
}) {
  const t = useT();
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {extra.map((b) => (
        <View
          key={b.key}
          accessible
          accessibilityLabel={t("mobile.playerCard.card.badgeA11y", { label: b.label })}
          className="flex-row items-center gap-1 rounded-full px-2 py-0.5"
          style={{ borderWidth: 1, borderColor: c.edge }}
        >
          <Icon as={b.icon} size={11} rawColor={c.ink} />
          <Text
            maxFontSizeMultiplier={1.3}
            className="font-body-semibold text-[11px]"
            style={{ color: c.ink }}
          >
            {b.label}
          </Text>
        </View>
      ))}
      {badges.map((b) => (
        <View
          key={b.kind}
          accessible
          accessibilityLabel={
            b.title
              ? t("mobile.playerCard.card.badgeTitledA11y", { label: b.label, title: b.title })
              : t("mobile.playerCard.card.badgeA11y", { label: b.label })
          }
          className="flex-row items-center gap-1 rounded-full px-2 py-0.5"
          style={{ borderWidth: 1, borderColor: c.edge }}
        >
          <Icon as={SPECIAL_DESIGNS[b.kind].icon} size={11} rawColor={c.ink} />
          <Text
            maxFontSizeMultiplier={1.3}
            className="font-body-semibold text-[11px]"
            style={{ color: c.ink }}
          >
            {b.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Numbers hidden: the tier is the headline (or the sport, for untiered cards). */
function TierEmblem({
  card,
  c,
  compact,
  large,
}: {
  card: PlayerCardView;
  c: TierFrameColors;
  compact: boolean;
  large: boolean;
}) {
  const t = useT();
  const position = "position" in card ? card.position : null;
  return (
    <View className="gap-1">
      {card.tier ? (
        <Text
          className={`font-display uppercase ${compact ? "text-3xl" : large ? "text-6xl" : "text-5xl"}`}
          style={{ color: c.ink, includeFontPadding: false }}
        >
          {t(PLAYER_TIER_KEY[card.tier])}
        </Text>
      ) : (
        <Pictogram name={pictogramOf(card.pictogram)} size={compact ? 24 : 32} rawColor={c.ink} />
      )}
      {position ? (
        <Small c={c} strong>
          {position}
        </Small>
      ) : null}
      {card.meta
        .filter((m) => m.value !== position)
        .map((m) => (
          <Small key={m.key} c={c}>
            {m.label}: {m.value}
          </Small>
        ))}
    </View>
  );
}

const TABULAR = { fontVariant: ["tabular-nums" as const] };
const DASH = "—";

/** Tier notches: parallelograms at the brand's 12° lean, one per tier step. */
function Notches({ count, color }: { count: number; color: string }) {
  const w = 7;
  const h = 10;
  const lean = h * Math.tan((12 * Math.PI) / 180);
  return (
    <Svg
      width={count * (w + 2)}
      height={h}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: count }, (_, i) => {
        const x = i * (w + 2);
        return (
          <Polygon
            key={i}
            points={`${x + lean},0 ${x + w},0 ${x + w - lean},${h} ${x},${h}`}
            fill={color}
          />
        );
      })}
    </Svg>
  );
}

function Big({
  children,
  c,
  compact,
  large = false,
}: {
  children: ReactNode;
  c: TierFrameColors;
  compact: boolean;
  large?: boolean;
}) {
  return (
    <Text
      className={`font-display ${compact ? "text-4xl" : large ? "text-8xl" : "text-7xl"}`}
      style={[TABULAR, { color: c.ink, includeFontPadding: false }]}
    >
      {children}
    </Text>
  );
}

function Small({
  children,
  c,
  strong = false,
}: {
  children: ReactNode;
  c: TierFrameColors;
  strong?: boolean;
}) {
  return (
    <Text
      className={strong ? "font-body-bold text-sm" : "font-body text-xs"}
      style={[TABULAR, { color: c.ink, opacity: strong ? 1 : 0.75 }]}
    >
      {children}
    </Text>
  );
}

function deltaText(delta: number | null): string | null {
  if (delta === null || delta === 0) return null;
  return delta > 0 ? `+${delta}` : String(delta);
}

/** Stats as a 2- or 3-column grid of "84 PAC" cells. */
function StatGrid({
  stats,
  c,
  columns = 3,
}: {
  stats: readonly CardStat[];
  c: TierFrameColors;
  columns?: 2 | 3;
}) {
  const t = useT();
  return (
    <View className="flex-row flex-wrap">
      {stats.map((s) => {
        const d = deltaText(s.delta);
        return (
          <View
            key={s.key}
            accessible
            accessibilityLabel={t("mobile.playerCard.card.statA11y", {
              label: s.label,
              value: s.value ?? t("mobile.playerCard.card.notRated"),
              delta: d ?? "none",
            })}
            className="flex-row items-baseline gap-1.5 py-1"
            style={{ width: `${100 / columns}%` }}
          >
            <Text
              maxFontSizeMultiplier={1.4}
              className="font-display text-2xl"
              style={[TABULAR, { color: c.ink }]}
            >
              {s.display}
            </Text>
            <Small c={c}>{s.abbr}</Small>
            {d ? <Small c={c}>{d}</Small> : null}
          </View>
        );
      })}
    </View>
  );
}

/** Labelled bars for ratings (ladder / level cards), filled with the frame edge — not volt. */
function StatBars({
  stats,
  c,
  max = 99,
}: {
  stats: readonly CardStat[];
  c: TierFrameColors;
  max?: number;
}) {
  return (
    <View className="gap-2">
      {stats.map((s) => {
        const top = s.total ?? max;
        const pct = s.value === null ? 0 : Math.max(0, Math.min(1, s.value / (top || 1)));
        return (
          <View
            key={s.key}
            accessible
            accessibilityLabel={`${s.label} ${s.display}`}
            className="gap-1"
          >
            <View className="flex-row justify-between">
              <Small c={c}>{s.label}</Small>
              <Small c={c} strong>
                {s.display}
              </Small>
            </View>
            <SpeedMeter value={pct} height={5} color={c.edge} />
          </View>
        );
      })}
    </View>
  );
}

/** The headline: what a thumbnail keeps. */
function Hero({
  card,
  c,
  compact,
  large,
}: {
  card: PlayerCardView;
  c: TierFrameColors;
  compact: boolean;
  large: boolean;
}) {
  const t = useT();
  if (card.numbersHidden && card.layout !== "belt")
    return <TierEmblem card={card} c={c} compact={compact} large={large} />;
  switch (card.layout) {
    case "rating":
      return (
        <View className="items-start">
          <Big c={c} compact={compact} large={large}>
            {card.overall ?? DASH}
          </Big>
          {card.position ? (
            <Small c={c} strong>
              {card.position}
            </Small>
          ) : null}
        </View>
      );
    case "ladder":
      return (
        <View>
          <Big c={c} compact={compact} large={large}>
            {card.overall ?? DASH}
          </Big>
          <View className="gap-0.5">
            {card.ladder ? (
              <Small c={c} strong>
                {t("mobile.playerCard.card.ladder", {
                  rank: card.ladder.rank,
                  of: card.ladder.of,
                })}
              </Small>
            ) : null}
            {card.plays ? <Small c={c}>{card.plays}</Small> : null}
          </View>
        </View>
      );
    case "statLine":
      return (
        <View className="items-start">
          <Big c={c} compact={compact} large={large}>
            {card.overall ?? DASH}
          </Big>
          {card.position ? (
            <Small c={c} strong>
              {card.position}
            </Small>
          ) : null}
        </View>
      );
    case "lane":
      return card.headline ? (
        <View>
          <Big c={c} compact={compact} large={large}>
            {card.headline.display}
          </Big>
          <Small c={c} strong>
            {card.headline.label}
            {card.headline.deltaDisplay ? `  ${card.headline.deltaDisplay}s` : ""}
          </Small>
        </View>
      ) : (
        <Small c={c}>{t("mobile.playerCard.card.noTimes")}</Small>
      );
    case "belt": {
      const p = card.progress;
      const swatch = beltSwatch(p.belt);
      return (
        <View className="flex-row items-center gap-3">
          <View
            className="h-8 flex-1 flex-row items-center justify-end gap-1 overflow-hidden rounded-sm pe-3"
            style={{
              backgroundColor: swatch ?? "transparent",
              borderWidth: 1,
              borderColor: c.edge,
              borderStyle: swatch ? "solid" : "dashed",
            }}
          >
            {Array.from({ length: p.maxStripes }, (_, i) => (
              <View
                key={i}
                className="h-full w-1.5"
                style={{
                  backgroundColor: i < p.stripes ? c.ink : "transparent",
                  opacity: i < p.stripes ? 0.85 : 0,
                }}
              />
            ))}
          </View>
          <View className="min-w-20 items-end">
            <Text className="font-heading-semibold text-lg" style={{ color: c.ink }}>
              {p.belt ?? DASH}
            </Text>
            {card.numbersHidden ? null : (
              <Small c={c}>
                {t("mobile.playerCard.card.stripes", { stripes: p.stripes, max: p.maxStripes })}
              </Small>
            )}
          </View>
        </View>
      );
    }
    case "level":
      return (
        <View className="flex-row items-end gap-2">
          <Big c={c} compact={compact} large={large}>
            {card.level ?? DASH}
          </Big>
          <View className="pb-2">
            <Small c={c} strong>
              {t("mobile.playerCard.card.levelOf", { of: card.of })}
            </Small>
          </View>
        </View>
      );
    case "pbBoard":
      return card.best ? (
        <View>
          <Big c={c} compact={compact} large={large}>
            {card.best.display}
          </Big>
          <Small c={c} strong>
            {card.best.label}
          </Small>
        </View>
      ) : (
        <Small c={c}>{t("mobile.playerCard.card.noPbs")}</Small>
      );
  }
}

/** Everything under the headline on a full card. */
function Details({ card, c }: { card: PlayerCardView; c: TierFrameColors }) {
  const t = useT();
  switch (card.layout) {
    case "rating":
      return <StatGrid stats={card.stats} c={c} />;
    case "ladder":
      return (
        <View className="gap-3">
          <StatBars stats={card.stats} c={c} />
          {card.recent.length ? (
            <View
              className="flex-row gap-1.5"
              accessible
              accessibilityLabel={t("mobile.playerCard.card.recentA11y", {
                results: card.recent
                  .map((r) =>
                    r === "W" ? t("mobile.playerCard.card.won") : t("mobile.playerCard.card.lost"),
                  )
                  .join(", "),
              })}
            >
              {card.recent.map((r, i) => (
                <View
                  key={i}
                  className="size-6 items-center justify-center rounded-sm"
                  style={{
                    borderWidth: 1,
                    borderColor: c.edge,
                    backgroundColor: r === "W" ? c.edge : "transparent",
                  }}
                >
                  <Text
                    className="font-body-bold text-xs"
                    style={{ color: r === "W" ? c.ground : c.ink }}
                  >
                    {r}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      );
    case "statLine":
      return (
        <View className="gap-3">
          <View
            className="flex-row justify-between rounded-sm px-1 py-2"
            style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.edge }}
          >
            {card.line.map((l) => (
              <View
                key={l.key}
                accessible
                accessibilityLabel={`${l.label}: ${l.display}`}
                className="items-center"
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  className="font-display text-2xl"
                  style={[TABULAR, { color: c.ink }]}
                >
                  {l.display}
                </Text>
                <Small c={c}>{l.abbr}</Small>
              </View>
            ))}
          </View>
          <StatGrid stats={card.skills} c={c} />
        </View>
      );
    case "lane":
      return (
        <View>
          {card.events.map((e, i) => (
            <View
              key={e.key}
              accessible
              accessibilityLabel={t("mobile.playerCard.card.laneA11y", {
                label: e.label,
                value: e.value === null ? t("mobile.playerCard.card.noTime") : e.display,
                pb: e.isNewPb ? "yes" : "no",
                delta: e.deltaDisplay || "none",
              })}
              className="flex-row items-center gap-3 py-2"
              style={i > 0 ? { borderTopWidth: 1, borderColor: c.pattern } : undefined}
            >
              <View className="w-12">
                <Small c={c} strong>
                  {t("mobile.units.m", { n: e.distance })}
                </Small>
              </View>
              <View className="flex-1">
                <Small c={c}>{e.stroke}</Small>
              </View>
              {e.isNewPb ? (
                <View
                  className="rounded-sm px-1.5 py-0.5"
                  style={{ borderWidth: 1, borderColor: c.edge }}
                >
                  <Text
                    maxFontSizeMultiplier={1.3}
                    className="font-body-bold text-[10px] uppercase"
                    style={{ color: c.ink }}
                  >
                    {t("mobile.playerCard.card.pb")}
                  </Text>
                </View>
              ) : null}
              {e.deltaDisplay ? <Small c={c}>{e.deltaDisplay}</Small> : null}
              <Text
                className="min-w-16 text-right font-display text-xl"
                style={[TABULAR, { color: c.ink }]}
              >
                {e.display}
              </Text>
            </View>
          ))}
        </View>
      );
    case "belt": {
      const p = card.progress;
      return (
        <View className="gap-3">
          <View className="flex-row gap-1" importantForAccessibility="no-hide-descendants">
            {Array.from({ length: p.of }, (_, i) => (
              <View
                key={i}
                className="h-1.5 flex-1 rounded-full"
                style={{ backgroundColor: c.edge, opacity: i <= p.index ? 1 : 0.2 }}
              />
            ))}
          </View>
          <Small c={c} strong>
            {p.isTop
              ? t("mobile.playerCard.card.topBelt")
              : p.readyToGrade
                ? t("mobile.playerCard.card.readyToGrade", {
                    next: p.next ?? DASH,
                    grading: card.nextGrading || "none",
                  })
                : t("mobile.playerCard.card.nextBelt", {
                    next: p.next ?? DASH,
                    grading: card.nextGrading || "none",
                  })}
          </Small>
          <StatGrid stats={card.techniques} c={c} />
        </View>
      );
    }
    case "level":
      return <StatBars stats={card.apparatus} c={c} />;
    case "pbBoard":
      return (
        <View>
          {card.events.map((e, i) => (
            <View
              key={e.key}
              accessible
              accessibilityLabel={t("mobile.playerCard.card.pbEventA11y", {
                label: e.label,
                display: e.display,
                improved: e.improved ? "yes" : "no",
              })}
              className="flex-row items-center justify-between py-2"
              style={i > 0 ? { borderTopWidth: 1, borderColor: c.pattern } : undefined}
            >
              <Small c={c}>{e.label}</Small>
              <View className="flex-row items-center gap-2">
                {e.improved ? (
                  <Small c={c} strong>
                    ▲
                  </Small>
                ) : null}
                <Text className="font-display text-xl" style={[TABULAR, { color: c.ink }]}>
                  {e.display}
                </Text>
              </View>
            </View>
          ))}
        </View>
      );
  }
}
