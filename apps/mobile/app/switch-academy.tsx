import { TenantList } from "@academorix/tenancy/native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useToast } from "heroui-native";
import { ScrollView, Text } from "react-native";

import { Eyebrow, Title } from "@/components/ui/typography";
import { PERSONAS } from "@/lib/persona";
import { useSignedIn } from "@/lib/session";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";

/**
 * The academy switcher sheet, opened from the header lockup when the person belongs to more
 * than one academy (a guardian with children at two, a coach who works at both). The server
 * checks the choice against memberships; the app never picks a tenant on its own.
 */
export default function SwitchAcademy() {
  const { t } = useI18n();
  const { persona } = useSignedIn();
  const { toast } = useToast();
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
    >
      <Title>{t("mobile.header.academies")}</Title>
      <Eyebrow>{t("mobile.switch.academy.switchTo")}</Eyebrow>
      <TenantList
        describe={(m) =>
          m.personas.length
            ? m.personas
                .map((p) =>
                  PERSONAS[p as keyof typeof PERSONAS]
                    ? t(PERSONAS[p as keyof typeof PERSONAS].labelKey)
                    : p,
                )
                .join(" · ")
            : t("mobile.switch.academy.staff")
        }
        onError={(message) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.switch.academy.switchFailed"),
            description: message,
          });
        }}
        onSwitched={() => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          if (router.canDismiss()) router.dismiss();
          else router.replace(PERSONAS[persona].root);
        }}
      />
      <Text className="font-body text-sm text-muted">{t("mobile.switch.academy.note")}</Text>
    </ScrollView>
  );
}
