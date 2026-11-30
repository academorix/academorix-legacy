/*
 * Collection points at check-out (C-shop-orders, MobileFamilyShopOrders frame 1): where the order
 * is handed over, each with a venue picture and who hands it over. The server has no read of
 * collection points yet, so this is props-driven: the route passes the list when it exists, and
 * the section does not show at all while the list is empty (no invented venue, no demo points).
 * One point is chosen at a time (a radio group); the chosen one carries a check, the border and the
 * word "Selected" to the screen reader, so colour is never the only signal.
 */
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { MediaStage } from "@/src/components/ui/media-stage";
import { PressableScale } from "@/src/components/ui/press";
import { Section } from "@/src/components/ui/section";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { Programme } from "@/src/functions/programme.function";

import type { ShopPicture } from "./types";

/** A place the family can collect from, and who hands the order over. */
export interface CollectionPointView {
  id: string;
  name: string;
  /** The venue or branch, as the academy names it. */
  venue: string;
  /** A picture of the venue on a signed URL; none yet = the tone ground. */
  picture: ShopPicture | null;
  /** Who hands it over: a staff member's name, or null when not named. */
  handoverBy: string | null;
  /** When it can be collected, in the academy's words; null = not stated. */
  hours: string | null;
  programme?: Programme | undefined;
}

export function CheckoutCollection({
  points,
  selectedId,
  onSelect,
}: {
  points: readonly CollectionPointView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  if (points.length === 0) return null;
  return (
    <Section title={t("mobile.checkout.collectTitle")}>
      <View
        className="gap-3"
        accessibilityRole="radiogroup"
        accessibilityLabel={t("mobile.checkout.collectTitle")}
      >
        {points.map((p) => {
          const selected = p.id === selectedId;
          const detail = [p.venue, p.hours].filter(Boolean).join(" · ");
          return (
            <PressableScale
              key={p.id}
              testID={`checkout.point.${p.id}`}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={t("mobile.checkout.pointA11y", {
                name: p.name,
                detail,
                hasHandover: p.handoverBy ? "yes" : "no",
                handover: p.handoverBy ?? "",
              })}
              onPress={() => {
                void Haptics.selectionAsync();
                onSelect(p.id);
              }}
              className={`overflow-hidden rounded-lg border bg-surface ${
                selected ? "border-accent" : "border-border"
              }`}
            >
              <MediaStage
                ratio="16:9"
                label={p.picture?.label ?? t("mobile.checkout.venuePicture", { name: p.venue })}
                uri={p.picture?.uri}
                programme={p.programme}
              />
              <View className="flex-row items-center gap-3 p-3">
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
                    {p.name}
                  </Text>
                  {detail ? (
                    <Text numberOfLines={2} className="font-body text-sm text-muted">
                      {detail}
                    </Text>
                  ) : null}
                  {p.handoverBy ? (
                    <Text numberOfLines={1} className="font-body text-xs text-muted">
                      {t("mobile.checkout.handover", { name: p.handoverBy })}
                    </Text>
                  ) : null}
                </View>
                {selected ? (
                  <View className="size-7 items-center justify-center rounded-full bg-accent">
                    <Icon as={Check} size={16} color="accent-foreground" strokeWidth={2.5} />
                  </View>
                ) : (
                  <View className="size-7 rounded-full border border-border" />
                )}
              </View>
            </PressableScale>
          );
        })}
      </View>
    </Section>
  );
}
