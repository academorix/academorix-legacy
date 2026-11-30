import { router } from "expo-router";
import { Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";
import { PressableScale } from "@/src/components/ui/press";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The desk's other jobs as tiles (board MobileStaffDesk frame 1): walk-in lookup, pickup, take
 * payment, register an athlete. Each shows only for what the member and the academy allow; the
 * tiles are plain surfaces (the one accent action of the screen is on the poster).
 */
export function DeskActions({
  can,
}: {
  can: { pickup: boolean; payment: boolean; register: boolean };
}) {
  const { t } = useI18n();
  const items: {
    id: string;
    icon: PictoName;
    label: string;
    href: string;
    on: boolean;
  }[] = [
    {
      id: "walkIn",
      icon: "venue",
      label: t("mobile.desk.action.walkIn"),
      href: "/staff/walk-in",
      on: true,
    },
    {
      id: "pickup",
      icon: "guardian",
      label: t("mobile.desk.action.pickup"),
      href: "/staff/pickup",
      on: can.pickup,
    },
    {
      id: "payment",
      icon: "payment",
      label: t("mobile.desk.action.payment"),
      href: "/staff/payment",
      on: can.payment,
    },
    {
      id: "register",
      icon: "athlete",
      label: t("mobile.desk.action.register"),
      href: "/staff/register",
      on: can.register,
    },
  ];
  return (
    <View className="flex-row flex-wrap gap-3" testID="desk.actions">
      {items
        .filter((i) => i.on)
        .map((i) => (
          <PressableScale
            key={i.id}
            accessibilityRole="button"
            accessibilityLabel={i.label}
            testID={`desk.action.${i.id}`}
            onPress={() => {
              void Haptics.selectionAsync();
              router.push(i.href as never);
            }}
            className="min-h-20 min-w-[44%] flex-1 justify-between gap-3 rounded-lg border border-border bg-surface p-3"
          >
            <Pictogram name={i.icon} size={24} color="foreground" />
            <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
              {i.label}
            </Text>
          </PressableScale>
        ))}
    </View>
  );
}
