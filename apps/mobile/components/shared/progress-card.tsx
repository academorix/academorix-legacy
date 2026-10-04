import {
  overallRating,
  ratingTier,
  sport,
  type AttributeDef,
  type AttributeValues,
  type SportKey,
  type Tier,
} from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { BigNum, DataNum, Eyebrow } from "@/components/ui/typography";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { useT } from "@/lib/i18n";
import type { AcademorixMessageKey, T } from "@/lib/message";

/**
 * The sport-driven player card (S5, agent-shared). Card type and fields come from
 * the Sport Registry's attribute set (rating_card | time_trial | belt) — never
 * from a branch on the sport's name. Read-only; editing lives in the coach's
 * assess sheet.
 */
export function ProgressCard({
  sportKey,
  values,
  name,
  teamName,
}: {
  sportKey: SportKey;
  values: AttributeValues;
  name: string;
  teamName?: string;
}) {
  const set = sport(sportKey).attributeSet;
  const props = { sportKey, values, name, teamName, attributes: set.attributes };
  switch (set.card) {
    case "rating_card":
      return <RatingCard {...props} />;
    case "time_trial":
      return <TimeTrialCard {...props} />;
    case "belt":
      return <BeltCard {...props} />;
  }
}

interface CardProps {
  sportKey: SportKey;
  values: AttributeValues;
  name: string;
  teamName?: string;
  attributes: readonly AttributeDef[];
}

const DASH = "—";

const TIER_LABEL: Record<Tier, AcademorixMessageKey> = {
  bronze: "mobile.progressCard.tier.bronze",
  silver: "mobile.progressCard.tier.silver",
  gold: "mobile.progressCard.tier.gold",
  diamond: "mobile.progressCard.tier.diamond",
};

function display(def: AttributeDef, v: AttributeValues[string] | undefined, t: T): string {
  if (v === undefined || v === null || v === "") return DASH;
  if (typeof v === "boolean") return v ? t("mobile.progressCard.yes") : t("mobile.progressCard.no");
  if (typeof v === "number" && def.type === "duration") return `${v.toFixed(2)}${def.unit ?? ""}`;
  if (typeof v === "number" && def.unit) return `${v}${def.unit}`;
  return String(v);
}

function groupBy(defs: readonly AttributeDef[]): [string, AttributeDef[]][] {
  const out = new Map<string, AttributeDef[]>();
  for (const d of defs) out.set(d.group, [...(out.get(d.group) ?? []), d]);
  return [...out];
}

function useTierColors(): Record<Tier, string> {
  const [gold, silver, bronze, diamond] = useCSSVariable([
    "--color-gold",
    "--color-silver",
    "--color-bronze",
    "--color-diamond",
  ]);
  return {
    gold: String(gold ?? "#c99a2e"),
    silver: String(silver ?? "#8a96a3"),
    bronze: String(bronze ?? "#a8643a"),
    diamond: String(diamond ?? "#3a7bd5"),
  };
}

/** Selects as chips (position, preferred foot, stroke…). */
function Chips({ defs, values }: { defs: readonly AttributeDef[]; values: AttributeValues }) {
  const t = useT();
  if (defs.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {defs.map((d) => (
        <View
          key={d.key}
          accessible
          accessibilityLabel={`${d.label}: ${display(d, values[d.key], t)}`}
          className="flex-row items-center gap-1.5 rounded-full bg-surface-secondary px-3 py-1"
        >
          <Text className="font-body text-xs text-muted">{d.label}</Text>
          <Text className="font-body-bold text-xs text-foreground">
            {display(d, values[d.key], t)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A labelled speed bar for a rating attribute, scaled between the def's min and max. */
function RatingBar({
  def,
  value,
}: {
  def: AttributeDef;
  value: AttributeValues[string] | undefined;
}) {
  const t = useT();
  const min = def.min ?? 0;
  const max = def.max ?? 100;
  const n = typeof value === "number" ? value : null;
  const pct = n === null ? 0 : Math.max(0, Math.min(1, (n - min) / (max - min || 1)));
  return (
    <View
      accessible
      accessibilityLabel={`${def.label}: ${
        n === null
          ? t("mobile.progressCard.notRated")
          : t("mobile.progressCard.ratingOf", { n, max })
      }`}
      className="gap-1.5"
    >
      <View className="flex-row items-center justify-between">
        <Text className="font-body-medium text-sm text-foreground">{def.label}</Text>
        <DataNum className="text-sm">{n ?? DASH}</DataNum>
      </View>
      <SpeedMeter value={pct} height={6} />
    </View>
  );
}

function RatingGroups({
  defs,
  values,
}: {
  defs: readonly AttributeDef[];
  values: AttributeValues;
}) {
  return (
    <View className="gap-4">
      {groupBy(defs).map(([group, items]) => (
        <View key={group} className="gap-2.5">
          <Eyebrow>{group}</Eyebrow>
          {items.map((d) => (
            <RatingBar key={d.key} def={d} value={values[d.key]} />
          ))}
        </View>
      ))}
    </View>
  );
}

function CardHeader({ name, teamName }: { name: string; teamName?: string }) {
  return (
    <View className="gap-0.5">
      <Text numberOfLines={1} className="font-heading-semibold text-xl text-foreground">
        {name}
      </Text>
      {teamName ? <Text className="font-body text-sm text-muted">{teamName}</Text> : null}
    </View>
  );
}

/** Rating card: overall as a big figure + medal tier, selects as chips, ratings as speed bars. */
function RatingCard({ sportKey, values, name, teamName, attributes }: CardProps) {
  const t = useT();
  const tiers = useTierColors();
  const overall = overallRating(sportKey, values);
  const tier = overall === null ? null : ratingTier(overall);
  const ratings = attributes.filter((a) => a.type === "rating");
  const others = attributes.filter((a) => a.type !== "rating");
  const summary =
    overall === null || tier === null
      ? t("mobile.progressCard.notYetRated", { name })
      : t("mobile.progressCard.overallA11y", {
          name,
          overall,
          tier: t(TIER_LABEL[tier]),
        });

  return (
    <View
      className="gap-5 rounded-md border border-border bg-surface p-5"
      style={{ borderCurve: "continuous" }}
    >
      <View accessible accessibilityLabel={summary} className="flex-row items-center gap-4">
        <View className="items-center gap-1">
          <BigNum className="text-6xl leading-[60px]">{overall ?? DASH}</BigNum>
          <View className="flex-row items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5">
            {tier ? (
              <View className="size-2 rounded-full" style={{ backgroundColor: tiers[tier] }} />
            ) : null}
            <Text className="font-body-semibold text-xs text-foreground">
              {tier ? t(TIER_LABEL[tier]) : t("mobile.progressCard.unrated")}
            </Text>
          </View>
        </View>
        <View className="flex-1">
          <CardHeader name={name} teamName={teamName} />
        </View>
      </View>
      <Chips defs={others} values={values} />
      <RatingGroups defs={ratings} values={values} />
    </View>
  );
}

/** Personal-best rows (durations with 2 decimals + unit), selects as chips. */
function TimeTrialCard({ values, name, teamName, attributes }: CardProps) {
  const t = useT();
  const times = attributes.filter((a) => a.type === "duration" || a.type === "number");
  const others = attributes.filter((a) => a.type === "select" || a.type === "boolean");
  const ratings = attributes.filter((a) => a.type === "rating");
  const recorded = times.filter((x) => typeof values[x.key] === "number").length;

  return (
    <View
      className="gap-4 rounded-md border border-border bg-surface p-5"
      style={{ borderCurve: "continuous" }}
    >
      <View
        accessible
        accessibilityLabel={t("mobile.progressCard.pbsRecorded", {
          name,
          recorded,
          total: times.length,
        })}
      >
        <CardHeader name={name} teamName={teamName} />
      </View>
      <Chips defs={others} values={values} />
      {groupBy(times).map(([group, items]) => (
        <View key={group} className="gap-1">
          <Eyebrow>{group}</Eyebrow>
          {items.map((d, i) => (
            <View
              key={d.key}
              accessible
              accessibilityLabel={`${d.label}: ${display(d, values[d.key], t)}`}
              className={`flex-row items-center justify-between py-2.5 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <Text className="font-body-medium text-base text-foreground">{d.label}</Text>
              <BigNum className="text-2xl">{display(d, values[d.key], t)}</BigNum>
            </View>
          ))}
        </View>
      ))}
      {ratings.length > 0 ? <RatingGroups defs={ratings} values={values} /> : null}
    </View>
  );
}

/** Common colour words → swatch. Data about colour names, not about any sport. */
const COLOUR_NAMES: Record<string, string> = {
  white: "#f4f4f5",
  yellow: "#facc15",
  orange: "#f97316",
  red: "#dc2626",
  green: "#16a34a",
  blue: "#2563eb",
  purple: "#7c3aed",
  brown: "#78350f",
  black: "#111111",
  grey: "#6b7280",
  gray: "#6b7280",
};

function swatch(label: string): string | null {
  const word = label.toLowerCase().split(/[\s-]+/)[0] ?? "";
  return COLOUR_NAMES[word] ?? null;
}

/** Current grade (first select with options) as a belt band + progression, ratings as bars. */
function BeltCard({ values, name, teamName, attributes }: CardProps) {
  const t = useT();
  const [accent, muted] = useThemeColor(["link", "muted"]);
  const grade = attributes.find((a) => a.type === "select" && (a.options?.length ?? 0) > 0);
  const current = grade ? values[grade.key] : undefined;
  const currentLabel = typeof current === "string" && current ? current : null;
  const colour = currentLabel ? (swatch(currentLabel) ?? accent) : null;
  const options = grade?.options ?? [];
  const rank = currentLabel ? options.indexOf(currentLabel) : -1;
  const ratings = attributes.filter((a) => a.type === "rating");
  const others = attributes.filter((a) => a !== grade && a.type !== "rating");
  const gradeLabel = grade?.label ?? t("mobile.progressCard.grade");
  const summary = `${name}, ${gradeLabel}: ${currentLabel ?? t("mobile.progressCard.notSet")}`;

  return (
    <View
      className="gap-4 rounded-md border border-border bg-surface p-5"
      style={{ borderCurve: "continuous" }}
    >
      <View accessible accessibilityLabel={summary} className="gap-3">
        <CardHeader name={name} teamName={teamName} />
        <View className="flex-row items-center gap-3">
          <View
            className={`h-7 flex-1 flex-row justify-end overflow-hidden rounded-md border ${colour ? "border-border" : "border-dashed border-border"}`}
            style={{ backgroundColor: colour ?? "transparent", borderCurve: "continuous" }}
          >
            {colour ? <View className="me-4 h-full w-5 bg-black/60" /> : null}
          </View>
          <View className="min-w-16 items-end">
            <Text className="font-body-bold text-base text-foreground">{currentLabel ?? DASH}</Text>
            <Text className="font-body text-xs text-muted">{gradeLabel}</Text>
          </View>
        </View>
        {options.length > 0 ? (
          <View className="flex-row gap-1" importantForAccessibility="no-hide-descendants">
            {options.map((o, i) => (
              <View
                key={o}
                className="h-1.5 flex-1 rounded-full"
                style={{
                  backgroundColor: i <= rank ? (swatch(o) ?? accent) : muted,
                  opacity: i <= rank ? 1 : 0.25,
                }}
              />
            ))}
          </View>
        ) : null}
      </View>
      <Chips defs={others} values={values} />
      {ratings.length > 0 ? <RatingGroups defs={ratings} values={values} /> : null}
    </View>
  );
}
