import { tierFrame, beltSwatch, type TierFrameColors } from "@academorix/brand/card-frames";
import type { CardStat, PlayerCardView } from "@academorix/domain";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Svg, { Polygon } from "react-native-svg";
import { useUniwind } from "uniwind";

import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { SportSurface } from "@/components/brand/sport-surface";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { pictogramOf } from "@/lib/sport-theme";

/**
 * The sport-dynamic player card. One component for every sport: the layout, stats and tier
 * come from `buildPlayerCard()` (which reads `SportConfig.card`); this file only switches on
 * `card.layout`, never on a sport's name. The tier sets the frame (brand palette only); the
 * sport sets the surface pattern and pictogram. Numbers are tabular; the tier is always
 * written out, so colour is never the only signal.
 */
export function PlayerCard({
  card,
  compact = false,
  footer,
}: {
  card: PlayerCardView;
  /** History thumbnails: headline only. */
  compact?: boolean;
  footer?: ReactNode;
}) {
  const { theme } = useUniwind();
  const frame = tierFrame(card.tier);
  const c = theme === "dark" ? frame.dark : frame.light;
  const pictogram: PictoName = pictogramOf(card.pictogram);

  return (
    <View
      accessible
      accessibilityRole="summary"
      accessibilityLabel={card.summary}
      className="overflow-hidden rounded-md"
      style={{
        backgroundColor: c.ground,
        borderColor: c.edge,
        borderWidth: frame.edgeWidth,
        borderCurve: "continuous",
      }}
    >
      <SportSurface pattern={card.pattern} color={c.pattern} opacity={0.9} />
      <View className={compact ? "gap-2 p-3" : "gap-4 p-5"}>
        <View className="flex-row items-center gap-2">
          <Pictogram name={pictogram} size={compact ? 16 : 20} rawColor={c.ink} />
          <Text
            numberOfLines={1}
            className="flex-1 font-body-semibold text-xs uppercase tracking-wider"
            style={{ color: c.ink, opacity: 0.75 }}
          >
            {card.sportName}
            {card.season ? ` · ${card.season}` : ""}
          </Text>
          <Notches count={frame.notches} color={c.edge} />
          {card.tierLabel ? (
            <Text className="font-body-bold text-xs uppercase" style={{ color: c.ink }}>
              {card.tierLabel}
            </Text>
          ) : null}
        </View>

        <Body card={card} c={c} compact={compact} />

        <View>
          <Text
            numberOfLines={1}
            className={`font-heading-semibold ${compact ? "text-sm" : "text-xl"}`}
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
        {footer}
      </View>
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
}: {
  children: ReactNode;
  c: TierFrameColors;
  compact: boolean;
}) {
  return (
    <Text
      className={`font-display ${compact ? "text-4xl" : "text-7xl"}`}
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
  return (
    <View className="flex-row flex-wrap">
      {stats.map((s) => {
        const d = deltaText(s.delta);
        return (
          <View
            key={s.key}
            accessible
            accessibilityLabel={`${s.label} ${s.value ?? "not rated"}${d ? `, ${d} since last assessment` : ""}`}
            className="flex-row items-baseline gap-1.5 py-1"
            style={{ width: `${100 / columns}%` }}
          >
            <Text className="font-display text-2xl" style={[TABULAR, { color: c.ink }]}>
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

function Body({
  card,
  c,
  compact,
}: {
  card: PlayerCardView;
  c: TierFrameColors;
  compact: boolean;
}) {
  switch (card.layout) {
    case "rating":
      return (
        <View className="flex-row items-center gap-4">
          <View className="items-center">
            <Big c={c} compact={compact}>
              {card.overall ?? DASH}
            </Big>
            {card.position ? (
              <Small c={c} strong>
                {card.position}
              </Small>
            ) : null}
          </View>
          {compact ? null : (
            <View className="flex-1">
              <StatGrid stats={card.stats} c={c} columns={2} />
            </View>
          )}
        </View>
      );
    case "ladder":
      return (
        <View className="gap-3">
          <View className="flex-row items-end gap-4">
            <Big c={c} compact={compact}>
              {card.overall ?? DASH}
            </Big>
            <View className="gap-0.5 pb-2">
              {card.ladder ? (
                <Small c={c} strong>
                  Ladder #{card.ladder.rank} of {card.ladder.of}
                </Small>
              ) : null}
              {card.plays ? <Small c={c}>{card.plays}</Small> : null}
            </View>
          </View>
          {compact ? null : (
            <>
              <StatBars stats={card.stats} c={c} />
              {card.recent.length ? (
                <View
                  className="flex-row gap-1.5"
                  accessible
                  accessibilityLabel={`Recent results: ${card.recent.map((r) => (r === "W" ? "won" : "lost")).join(", ")}`}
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
            </>
          )}
        </View>
      );
    case "statLine":
      return (
        <View className="gap-3">
          <View className="flex-row items-center gap-4">
            <Big c={c} compact={compact}>
              {card.overall ?? DASH}
            </Big>
            {card.position ? (
              <Small c={c} strong>
                {card.position}
              </Small>
            ) : null}
          </View>
          {compact ? null : (
            <>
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
                    <Text className="font-display text-2xl" style={[TABULAR, { color: c.ink }]}>
                      {l.display}
                    </Text>
                    <Small c={c}>{l.abbr}</Small>
                  </View>
                ))}
              </View>
              <StatGrid stats={card.skills} c={c} />
            </>
          )}
        </View>
      );
    case "lane":
      return (
        <View className="gap-3">
          {card.headline ? (
            <View>
              <Big c={c} compact={compact}>
                {card.headline.display}
              </Big>
              <Small c={c} strong>
                {card.headline.label}
                {card.headline.deltaDisplay ? `  ${card.headline.deltaDisplay}s` : ""}
              </Small>
            </View>
          ) : (
            <Small c={c}>No times recorded yet</Small>
          )}
          {compact ? null : (
            <View>
              {card.events.map((e, i) => (
                <View
                  key={e.key}
                  accessible
                  accessibilityLabel={`${e.label}: ${e.value === null ? "no time" : e.display}${e.isNewPb ? ", new personal best" : ""}${e.deltaDisplay ? `, ${e.deltaDisplay} seconds` : ""}`}
                  className="flex-row items-center gap-3 py-2"
                  style={i > 0 ? { borderTopWidth: 1, borderColor: c.pattern } : undefined}
                >
                  <View className="w-12">
                    <Small c={c} strong>
                      {e.distance}m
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
                        className="font-body-bold text-[10px] uppercase"
                        style={{ color: c.ink }}
                      >
                        PB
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
          )}
        </View>
      );
    case "belt": {
      const p = card.progress;
      const swatch = beltSwatch(p.belt);
      return (
        <View className="gap-3">
          <View className="flex-row items-center gap-3">
            <View
              className="h-8 flex-1 flex-row items-center justify-end gap-1 overflow-hidden rounded-sm pr-3"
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
              <Small c={c}>
                {p.stripes}/{p.maxStripes} stripes
              </Small>
            </View>
          </View>
          {compact ? null : (
            <>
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
                  ? "Top belt"
                  : p.readyToGrade
                    ? `Ready to grade for ${p.next}${card.nextGrading ? ` · ${card.nextGrading}` : ""}`
                    : `Next: ${p.next ?? DASH}${card.nextGrading ? ` · grading ${card.nextGrading}` : ""}`}
              </Small>
              <StatGrid stats={card.techniques} c={c} />
            </>
          )}
        </View>
      );
    }
    case "level":
      return (
        <View className="gap-3">
          <View className="flex-row items-end gap-2">
            <Big c={c} compact={compact}>
              {card.level ?? DASH}
            </Big>
            <View className="pb-2">
              <Small c={c} strong>
                Level · of {card.of}
              </Small>
            </View>
          </View>
          {compact ? null : <StatBars stats={card.apparatus} c={c} />}
        </View>
      );
    case "pbBoard":
      return (
        <View className="gap-3">
          {card.best ? (
            <View>
              <Big c={c} compact={compact}>
                {card.best.display}
              </Big>
              <Small c={c} strong>
                {card.best.label}
              </Small>
            </View>
          ) : (
            <Small c={c}>No personal bests yet</Small>
          )}
          {compact ? null : (
            <View>
              {card.events.map((e, i) => (
                <View
                  key={e.key}
                  accessible
                  accessibilityLabel={`${e.label}: ${e.display}${e.improved ? ", improved" : ""}`}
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
          )}
        </View>
      );
  }
}
