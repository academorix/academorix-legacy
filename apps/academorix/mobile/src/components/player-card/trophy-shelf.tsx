import type { SpecialCardKind } from "@academorix/domain";
import type { LucideIcon } from "lucide-react-native";
import { Check } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Section } from "@/src/components/ui/section";
import { SPECIAL_CARD_KEY } from "@/src/functions/domain-labels.function";
import { shortDate } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";

import { SPECIAL_DESIGNS } from "./special-designs";

/** One special card on the shelf (the server's own view of it). */
export interface ShelfSpecial {
  id: string;
  kind: SpecialCardKind;
  /** "vs Al Riffa", "Gulf Cup 2026": no school or place. */
  title: string | null;
  /** An ISO date. */
  awardedOn: string;
  awardedByName: string;
}

/** An honour that is not a special card (goals achieved). Shown, not tappable. */
export interface ShelfExtra {
  key: string;
  label: string;
  icon: LucideIcon;
}

const TILE_W = 148;

/**
 * The card's trophy shelf: the special cards the athlete holds, newest first, each on its own
 * design's ground and frame, plus the other honours the card carries. Tapping a special dresses
 * the big card in it (and again to undress it); the tile then says so in words as well as in its
 * outline. Props-driven: the card screen decides what is on the shelf. The awards a coach issues
 * from templates, with their certificate files, are the Development screen's own list.
 */
export function TrophyShelf({
  specials,
  extras,
  showing,
  onToggle,
  testIDPrefix,
}: {
  specials: readonly ShelfSpecial[];
  extras: readonly ShelfExtra[];
  showing: SpecialCardKind | null;
  onToggle: (kind: SpecialCardKind) => void;
  testIDPrefix: string;
}) {
  const t = useT();
  const count = specials.length + extras.length;
  if (count === 0) return null;
  return (
    <Section title={t("mobile.playerCard.shelf.title")}>
      <View className="flex-row items-center gap-2 px-1">
        <Pill label={t("mobile.playerCard.shelf.count", { count })} rowHeight />
        {specials.length ? (
          <Text className="flex-1 font-body text-xs text-muted">
            {t("mobile.playerCard.shelf.hint")}
          </Text>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-3 px-1"
        accessibilityLabel={t("mobile.playerCard.shelf.a11y", { count })}
      >
        {specials.map((s) => {
          const design = SPECIAL_DESIGNS[s.kind];
          const c = design.colors;
          const on = showing === s.kind;
          const label = t(SPECIAL_CARD_KEY[s.kind]);
          return (
            <PressableScale
              key={s.id}
              testID={`${testIDPrefix}.${s.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t("mobile.playerCard.enrollment.specialA11y", {
                label: s.title ? `${label}, ${s.title}` : label,
                by: s.awardedByName,
                showing: on ? "yes" : "no",
              })}
              onPress={() => onToggle(s.kind)}
              className="min-h-11 gap-2 overflow-hidden rounded-md p-3"
              style={{
                width: TILE_W,
                backgroundColor: c.ground,
                borderColor: c.edge,
                borderWidth: on ? 3 : design.edgeWidth > 2 ? 2 : 1,
                borderStyle: design.edgeStyle,
                borderCurve: "continuous",
                opacity: showing && !on ? 0.65 : 1,
              }}
            >
              <View
                className="size-9 items-center justify-center rounded-full"
                style={{ backgroundColor: c.edge }}
              >
                <Icon as={design.icon} size={18} rawColor={c.ground} />
              </View>
              <View className="gap-0.5">
                <Text
                  numberOfLines={2}
                  className="font-body-bold text-xs uppercase tracking-wider"
                  style={{ color: c.ink }}
                >
                  {label}
                </Text>
                {s.title ? (
                  <Text
                    numberOfLines={2}
                    className="font-body-semibold text-sm"
                    style={{ color: c.ink }}
                  >
                    {s.title}
                  </Text>
                ) : null}
                <Text
                  className="font-body text-xs"
                  style={{ color: c.ink, opacity: 0.75, fontVariant: ["tabular-nums"] }}
                >
                  {shortDate(s.awardedOn)}
                </Text>
              </View>
              {on ? (
                <View className="flex-row items-center gap-1">
                  <Icon as={Check} size={12} rawColor={c.ink} strokeWidth={2.5} />
                  <Text className="font-body-bold text-xs" style={{ color: c.ink }}>
                    {t("mobile.playerCard.shelf.shown")}
                  </Text>
                </View>
              ) : null}
            </PressableScale>
          );
        })}
        {extras.map((e) => (
          <View
            key={e.key}
            testID={`${testIDPrefix}.${e.key}`}
            accessible
            accessibilityLabel={e.label}
            className="justify-between gap-2 rounded-md border border-border bg-surface p-3"
            style={{ width: TILE_W, borderCurve: "continuous" }}
          >
            <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
              <Icon as={e.icon} size={18} />
            </View>
            <Text numberOfLines={3} className="font-body-semibold text-sm text-foreground">
              {e.label}
            </Text>
          </View>
        ))}
      </ScrollView>
    </Section>
  );
}
