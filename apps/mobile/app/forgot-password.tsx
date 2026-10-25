import { isApiError } from "@academorix/api";
import { useRequestPasswordReset } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { MailCheck } from "lucide-react-native";
import { useState } from "react";
import { AccessibilityInfo, ScrollView, Text, View } from "react-native";

import { useReadableContentStyle } from "@/components/ui/adaptive";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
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
      await request.mutateAsync({
        email: address,
        locale: locale === "ar" || locale === "ru" ? locale : "en",
      });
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
      <ScrollView
        {...verticalScrollProps()}
        contentContainerStyle={SHEET_CONTENT}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      >
        <View className="gap-3" accessibilityLiveRegion="polite">
          <Icon as={MailCheck} size={32} color="accent" />
          <Title>{t("mobile.forgotPassword.sentTitle")}</Title>
          <Text className="font-body text-base leading-6 text-foreground">
            {t("mobile.forgotPassword.sent")}
          </Text>
          <Text className="font-body text-sm text-muted">
            {t("mobile.forgotPassword.sentNext")}
          </Text>
        </View>
        <Button
          size="lg"
          onPress={() => router.back()}
          accessibilityLabel={t("mobile.forgotPassword.done")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.forgotPassword.done")}
          </Button.Label>
        </Button>
      </ScrollView>
    );

  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerStyle={SHEET_CONTENT}
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-1">
        <Title>{t("mobile.forgotPassword.title")}</Title>
        <Text className="font-body text-sm text-muted">{t("mobile.forgotPassword.body")}</Text>
      </View>

      <TextField isInvalid={!!error} isRequired>
        <Label className="font-body-semibold">{t("mobile.forgotPassword.email")}</Label>
        <Input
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

      <Button
        size="lg"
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
    </ScrollView>
  );
}
