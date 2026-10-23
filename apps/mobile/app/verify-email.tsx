import { isApiError } from "@academorix/api";
import { useResendVerification } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { MailCheck } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { consoleUrl } from "@/lib/console-url";
import { setFirstRunFlag } from "@/lib/first-run-store";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSession } from "@/lib/session";

/**
 * The soft "verify your email" sheet (TASKLIST 5.8): resend the link, or Skip for now. It never
 * blocks the app; the first-run checklist keeps the item until the address is verified.
 */
export default function VerifyEmail() {
  const { t } = useI18n();
  const { me } = useSession();
  const resend = useResendVerification();
  const { toast } = useToast();
  const email = me?.user.email ?? "";

  const callbackURL = consoleUrl("/sign-up?verified=1");
  const send = () =>
    callbackURL &&
    resend.mutate(
      { email, callbackURL },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("mobile.verify.sent") });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : t("mobile.verify.failed"),
          });
        },
      },
    );

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="items-center gap-3">
        <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
          <Icon as={MailCheck} size={30} />
        </View>
        <Title className="text-center">{t("mobile.verify.title")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.verify.body", { email })}
        </Text>
      </View>
      <View className="gap-2">
        <Button
          size="lg"
          isDisabled={resend.isPending || !email || !callbackURL}
          onPress={send}
          testID="verify-email.resend"
          accessibilityLabel={t("mobile.verify.resend")}
        >
          {resend.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{t("mobile.verify.resend")}</Button.Label>
        </Button>
        <Button
          size="lg"
          variant="ghost"
          testID="verify-email.skip"
          accessibilityLabel={t("mobile.verify.skip")}
          accessibilityHint={t("mobile.verify.skipHint")}
          onPress={() => {
            if (me) void setFirstRunFlag("verifySkipped", me.user.id);
            router.back();
          }}
        >
          <Button.Label className="font-body-semibold">{t("mobile.verify.skip")}</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
