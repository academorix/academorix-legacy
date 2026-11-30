import { useResendVerification } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Illustration } from "@/src/components/brand/illustration";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { consoleUrl } from "@/src/functions/console-url.function";
import { setFirstRunFlag } from "@/src/functions/first-run-store.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSession } from "@/src/components/session/session";

/**
 * The soft "verify your email" sheet (TASKLIST 5.8): resend the link, or Skip for now. It never
 * blocks the app; the first-run checklist keeps the item until the address is verified.
 *
 * The look (mobile revamp B2, frame 14): the accent tone pool behind the top of the sheet, the inbox
 * drawing, words and buttons arriving in order once. Presentation only.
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
        onError: (e) => toastFailure(toast, t("mobile.verify.failed"), e),
      },
    );

  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="verifyEmail.glow" height={260} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-6 px-5 pb-10 pt-8"
        testID="verify-email.screen"
      >
        <Rise index={0} className="items-center gap-3">
          <Illustration name="empty-inbox" width={160} />
          <Title className="text-center">{t("mobile.verify.title")}</Title>
          <Text className="text-center font-body text-sm text-muted">
            {t("mobile.verify.body", { email })}
          </Text>
        </Rise>
        <Rise index={1} className="gap-2">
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
        </Rise>
      </ScrollView>
    </View>
  );
}
