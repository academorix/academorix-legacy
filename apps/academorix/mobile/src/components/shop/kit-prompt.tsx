/*
 * KitPrompt (C-shop, MobileFamilyShop frame 5): the sheet that offers a child's team kit after
 * the child is registered ("this child's team needs this kit"). A formSheet body: the sheet
 * header, a strip of the kit's pictures on stages, the one accent action (see the kit) and a
 * quiet "Not now". Props only: the server does not say which kit a team needs yet, so the Home
 * screen shows this sheet only when the caller can fill it. The child's first name is the only
 * personal word and it stays on the screen: it is never in a notification or an analytics event.
 */
import { Button } from "heroui-native";
import { ScrollView, View } from "react-native";

import { MediaStage } from "@/src/components/ui/media-stage";
import { heroPressAnimation } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import type { Programme } from "@/src/functions/programme.function";

import type { ShopPicture } from "./types";

export function KitPrompt({
  childName,
  teamName,
  programme,
  pictures,
  onOpen,
  onLater,
}: {
  childName: string;
  teamName: string;
  programme?: Programme | undefined;
  /** The kit's items, picture first. */
  pictures: readonly ShopPicture[];
  onOpen: () => void;
  onLater: () => void;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  return (
    <View testID="shop.kitPrompt" className="gap-4 bg-background p-4">
      <Rise index={0}>
        <SheetHeader
          title={t("mobile.shop.kitPrompt.title", { team: teamName })}
          subtitle={t("mobile.shop.kitPrompt.body", { name: childName })}
        />
      </Rise>
      {pictures.length > 0 ? (
        <Rise index={1}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-3"
            testID="shop.kitPrompt.pictures"
          >
            {pictures.map((p, i) => (
              <View key={`${i}-${p.uri ?? "none"}`} className="w-32">
                <MediaStage ratio="4:5" rounded label={p.label} uri={p.uri} programme={programme} />
              </View>
            ))}
          </ScrollView>
        </Rise>
      ) : null}
      <Rise index={2} className="gap-2">
        <Button
          testID="shop.kitPrompt.open"
          size="md"
          variant="primary"
          animation={heroPressAnimation(reduced)}
          accessibilityLabel={t("mobile.shop.kitPrompt.openA11y", { team: teamName })}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onOpen();
          }}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.shop.kitPrompt.open")}
          </Button.Label>
        </Button>
        <Button
          testID="shop.kitPrompt.later"
          size="md"
          variant="secondary"
          accessibilityLabel={t("mobile.shop.kitPrompt.laterA11y")}
          onPress={onLater}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.shop.kitPrompt.later")}
          </Button.Label>
        </Button>
      </Rise>
    </View>
  );
}
