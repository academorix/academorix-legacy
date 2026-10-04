import { isIdentityError } from "@academorix/identity";
import * as Haptics from "expo-haptics";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { ChevronLeft } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { SafeAreaView } from "@/components/ui/styled";
import { LTR_INPUT, useT } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSession } from "@/lib/session";

/*
 * The second step of a password sign-in when the account has two-step verification on (spec 044,
 * Requirement 6.4): a 6-digit code from the authenticator, or one of the saved backup codes. The
 * code field autofills from the platform (iOS `oneTimeCode`, Android `sms-otp`) and accepts a
 * paste (10.3). Biometric unlock is not a second factor and isn't offered here (6.9).
 */
export function TwoFactorStep({ onBack }: { onBack: () => void }) {
  const t = useT();
  const { verifyTwoFactor } = useSession();
  const [factor, setFactor] = useState<"totp" | "backup_code">("totp");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totp = factor === "totp";

  const submit = async () => {
    if (!code.trim()) return setError(t("auth.twoFactor.empty"));
    setPending(true);
    setError(null);
    try {
      await verifyTwoFactor({ factor, code });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setError(
        isIdentityError(e, "rate_limited")
          ? t("auth.twoFactor.rateLimited")
          : isIdentityError(e, "invalid_code") || isIdentityError(e, "invalid_credentials")
            ? t("auth.twoFactor.invalid")
            : t("mobile.auth.error.generic"),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          {...verticalScrollProps()}
          contentContainerClassName="gap-6 px-5 pb-12 pt-4"
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            accessibilityLabel={t("auth.signIn.back")}
            accessibilityRole="button"
            className="min-h-11 flex-row items-center gap-1 self-start"
            hitSlop={8}
            onPress={onBack}
          >
            <Icon as={ChevronLeft} mirror size={20} color="muted" />
            <Text className="font-body-semibold text-sm text-muted">{t("auth.signIn.back")}</Text>
          </Pressable>
          <View className="gap-2">
            <Text
              accessibilityRole="header"
              className="font-display text-3xl uppercase text-foreground"
            >
              {t(totp ? "auth.twoFactor.title" : "auth.twoFactor.backupTitle")}
            </Text>
            <Text className="font-body text-base leading-6 text-muted">
              {t(totp ? "auth.twoFactor.body" : "auth.twoFactor.backupBody")}
            </Text>
          </View>
          <TextField isInvalid={!!error}>
            <Label className="font-body-semibold">
              {t(totp ? "auth.twoFactor.code" : "auth.twoFactor.backupCode")}
            </Label>
            <Input
              autoFocus
              autoCapitalize="none"
              autoComplete={totp ? "sms-otp" : "off"}
              autoCorrect={false}
              className="font-body text-lg tracking-widest"
              keyboardType={totp ? "number-pad" : "default"}
              maxLength={totp ? 6 : 32}
              returnKeyType="go"
              style={LTR_INPUT}
              textContentType={totp ? "oneTimeCode" : "none"}
              value={code}
              onChangeText={(v) => {
                setError(null);
                setCode(totp ? v.replace(/\D/g, "").slice(0, 6) : v);
              }}
              onSubmitEditing={() => void submit()}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </TextField>
          <Button isDisabled={pending} size="lg" onPress={() => void submit()}>
            {pending ? (
              <ButtonSpinner />
            ) : (
              <Button.Label className="font-body-semibold">
                {t("auth.twoFactor.verify")}
              </Button.Label>
            )}
          </Button>
          <Pressable
            accessibilityRole="button"
            className="min-h-11 items-center justify-center"
            hitSlop={8}
            onPress={() => {
              setCode("");
              setError(null);
              setFactor(totp ? "backup_code" : "totp");
            }}
          >
            <Text className="font-body-semibold text-sm text-link">
              {t(totp ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
