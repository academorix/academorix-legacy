/*
 * PictureCarousel (C-shop, MobileFamilyShop frame 3): the product's pictures, one per page, each
 * on a MediaStage (1:1). A glass tag on the picture says which one it is ("2 of 4") so the
 * position is a word, not only a dot. With no picture yet the stage shows the programme's tone
 * ground: a product is never a grey box. Pages snap; the scroll follows the layout direction.
 */
import { useRef, useState, type ComponentRef } from "react";
import { ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent } from "react-native";

import { GlassTag, MediaStage } from "@/src/components/ui/media-stage";
import { useI18n } from "@/src/components/i18n/i18n";
import type { Programme } from "@/src/functions/programme.function";

import type { ShopPicture } from "./types";

export function PictureCarousel({
  pictures,
  fallbackLabel,
  programme,
  testID = "shop.carousel",
}: {
  pictures: readonly ShopPicture[];
  /** The product's name, for the stage's spoken label when a picture has none. */
  fallbackLabel: string;
  programme?: Programme | undefined;
  testID?: string;
}) {
  const { t } = useI18n();
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const pages: readonly ShopPicture[] = pictures.length
    ? pictures
    : [{ uri: null, label: fallbackLabel }];
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onEnd = (e: { nativeEvent: NativeScrollEvent }) => {
    if (width > 0) setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  };
  return (
    <View testID={testID} onLayout={onLayout} className="overflow-hidden rounded-xl">
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onEnd}
        accessibilityRole="adjustable"
        accessibilityLabel={t("mobile.shop.picturesA11y", { name: fallbackLabel })}
        accessibilityValue={{ min: 1, max: pages.length, now: page + 1 }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => {
          if (width <= 0) return;
          const next = Math.min(
            pages.length - 1,
            Math.max(0, page + (e.nativeEvent.actionName === "increment" ? 1 : -1)),
          );
          setPage(next);
          scroller.current?.scrollTo({ x: next * width, animated: false });
        }}
        ref={scroller}
      >
        {pages.map((p, i) => (
          <View key={`${i}-${p.uri ?? "none"}`} style={{ width: width || undefined }}>
            <MediaStage
              ratio="1:1"
              label={p.label || fallbackLabel}
              uri={p.uri}
              programme={programme}
              testID={`${testID}.page.${i}`}
              topEnd={
                pages.length > 1 ? (
                  <GlassTag
                    testID={`${testID}.position`}
                    label={t("mobile.shop.pictureCount", { n: i + 1, total: pages.length })}
                  />
                ) : undefined
              }
            />
          </View>
        ))}
      </ScrollView>
      {pages.length > 1 ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-x-0 bottom-3 flex-row justify-center gap-1.5"
        >
          {pages.map((p, i) => (
            <View
              key={`dot-${i}-${p.uri ?? "none"}`}
              className={`h-1.5 rounded-full ${i === page ? "w-5 bg-accent" : "w-1.5 bg-chalk/60"}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
