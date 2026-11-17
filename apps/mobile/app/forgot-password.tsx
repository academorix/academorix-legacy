import { isApiError } from "@academorix/api";
import { useRequestPasswordReset } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { AccessibilityInfo, ScrollView, Text, View } from "react-native";

import { useReadableContentStyle } from "@/components/ui/adaptive";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Rise } from "@/components/ui/rise";
import { SuccessTick } from "@/components/ui/success-tick";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Title } from "@/components/ui/typography";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { AUTH_TABLET_MAX_WIDTH } from "@/lib/layout";
import { verticalScrollProps } from "@/lib/scroll";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "Forgot password?" — a native formSheet over sign-in. Emails a reset link in the app's
 * language; the server answers the same for every address, so the confirmation never says
 * whether an account exists. The link opens the console's /reset-password page in the
 * browser, where the new password is chosen; the person then signs in here.
 *
 * The look (mobile revamp B2, frame 13): the accent tone pool behind the top of the sheet, blocks
 * arriving in order once, and a success tick that draws itself once when the link has been sent.
 */
export default function ForgotPassword() {
  const { t, locale } = useI18n();
  const params = useLocalSearchParams<{ email?: string }>();
  const request = useRequestPasswordReset();
  const [email, setEmail] = useState(typeof params.email === "string" ? params.email : "");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // iPad (≥ medium): the sheet is wider than a phone, so the form stays one centred column.
  const SHEET_CONTENT = useReadableContentStyle(AUTH_TABLET_MAX_WIDTH);

  const submit = async () => {
    const address = email.trim();
    if (!EMAIL.test(address)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return setError(t("mobile.forgotPassword.error.email"));
    }
    setError(null);
    try {
      await request.mutateAsync({ email: address, locale: locale === "ar" ? "ar" : "en" });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSent(true);
      AccessibilityInfo.announceForAccessibility(t("mobile.forgotPassword.sent"));
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(
        isApiError(e, "resource_exhausted")
          ? t("mobile.forgotPassword.error.rateLimited")
          : isApiError(e, "invalid_argument")
            ? t("mobile.forgotPassword.error.email")
            : t("mobile.forgotPassword.error.generic"),
      );
    }
  };

  if (sent)
    return (
      <View className="flex-1 bg-background">
        <ToneGlow testID="forgotPassword.glow" height={240} />
        <ScrollView
          {...verticalScrollProps()}
          contentContainerStyle={SHEET_CONTENT}
          contentContainerClassName="gap-5 px-5 pb-10 pt-6"
          testID="forgotPassword.sent"
        >
          <Rise index={0} className="gap-3">
            <View accessibilityLiveRegion="polite" className="gap-3">
              <SuccessTick size={48} label={t("mobile.forgotPassword.sentTitle")} />
              <Title>{t("mobile.forgotPassword.sentTitle")}</Title>
              <Text className="font-body text-base leading-6 text-foreground">
                {t("mobile.forgotPassword.sent")}
              </Text>
              <Text className="font-body text-sm text-muted">
                {t("mobile.forgotPassword.sentNext")}
              </Text>
            </View>
          </Rise>
          <Rise index={1}>
            <Button
              size="lg"
              testID="forgotPassword.done"
              onPress={() => router.back()}
              accessibilityLabel={t("mobile.forgotPassword.done")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.forgotPassword.done")}
              </Button.Label>
            </Button>
          </Rise>
        </ScrollView>
      </View>
    );

  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="forgotPassword.glow" height={240} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerStyle={SHEET_CONTENT}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
        testID="forgotPassword.screen"
      >
        <Rise index={0} className="gap-1">
          <Title>{t("mobile.forgotPassword.title")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.forgotPassword.body")}</Text>
        </Rise>

        <Rise index={1}>
          <TextField isInvalid={!!error} isRequired>
            <Label className="font-body-semibold">{t("mobile.forgotPassword.email")}</Label>
            <Input
              testID="forgotPassword.email"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setError(null);
              }}
              autoFocus={!email}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              style={LTR_INPUT}
              returnKeyType="send"
              onSubmitEditing={() => void submit()}
              className="font-body"
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </TextField>
        </Rise>

        <Rise index={2}>
          <Button
            size="lg"
            testID="forgotPassword.submit"
            isDisabled={!email.trim() || request.isPending}
            onPress={() => void submit()}
            accessibilityLabel={t("mobile.forgotPassword.submit")}
          >
            {request.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {request.isPending
                ? t("mobile.forgotPassword.sending")
                : t("mobile.forgotPassword.submit")}
            </Button.Label>
          </Button>
        </Rise>
      </ScrollView>
    </View>
  );
}
