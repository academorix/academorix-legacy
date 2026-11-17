import { isIdentityError } from "@academorix/identity";
import * as Haptics from "@/lib/haptics";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { ChevronLeft } from "lucide-react-native";
import { useState } from "react";
import { Text } from "react-native";

import { CodeField } from "@/components/ui/code-field";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { LTR_INPUT, useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";

import { AuthFrame } from "./auth-frame";

/*
 * The second step of a password sign-in when the account has two-step verification on (spec 044,
 * Requirement 6.4): a 6-digit code from the authenticator, or one of the saved backup codes. The
 * code field autofills from the platform (iOS `oneTimeCode`, Android `sms-otp`) and accepts a
 * paste (10.3). Biometric unlock is not a second factor and isn't offered here (6.9).
 *
 * The look (mobile revamp B2): the authenticator code is the kit's `CodeField` (six cells, digits
 * only, a shake with an icon and words when it is wrong); a saved backup code is longer and holds
 * letters, so it stays a text field. The button still sends it; nothing is submitted on its own.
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
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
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
    // The panel holds: the person is mid-sign-in, nothing should move beside the code field.
    <AuthFrame held gap="gap-6">
      <PressableScale
        testID="twoFactor.back"
        accessibilityLabel={t("auth.signIn.back")}
        accessibilityRole="button"
        className="min-h-11 flex-row items-center gap-1 self-start"
        hitSlop={8}
        onPress={onBack}
      >
        <Icon as={ChevronLeft} mirror size={20} color="muted" />
        <Text className="font-body-semibold text-sm text-muted">{t("auth.signIn.back")}</Text>
      </PressableScale>
      <Rise index={0} className="gap-2">
        <Text
          accessibilityRole="header"
          className="font-display text-3xl uppercase text-foreground"
        >
          {t(totp ? "auth.twoFactor.title" : "auth.twoFactor.backupTitle")}
        </Text>
        <Text className="font-body text-base leading-6 text-muted">
          {t(totp ? "auth.twoFactor.body" : "auth.twoFactor.backupBody")}
        </Text>
      </Rise>
      {totp ? (
        <CodeField
          testID="twoFactor.code"
          length={6}
          value={code}
          onChange={(next) => {
            setError(null);
            setCode(next);
          }}
          status={error ? "error" : "idle"}
          {...(error ? { errorMessage: error } : {})}
          label={t("auth.twoFactor.code")}
          autoFocus
          disabled={pending}
        />
      ) : (
        <TextField isInvalid={!!error}>
          <Label className="font-body-semibold">{t("auth.twoFactor.backupCode")}</Label>
          <Input
            testID="twoFactor.code"
            autoFocus
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            className="font-body text-lg tracking-widest"
            keyboardType="default"
            maxLength={32}
            returnKeyType="go"
            style={LTR_INPUT}
            textContentType="none"
            value={code}
            onChangeText={(v) => {
              setError(null);
              setCode(v);
            }}
            onSubmitEditing={() => void submit()}
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </TextField>
      )}
      <Button
        testID="twoFactor.verify"
        isDisabled={pending}
        size="lg"
        onPress={() => void submit()}
      >
        {pending ? (
          <ButtonSpinner />
        ) : (
          <Button.Label className="font-body-semibold">{t("auth.twoFactor.verify")}</Button.Label>
        )}
      </Button>
      <PressableScale
        testID="twoFactor.switch"
        accessibilityRole="button"
        accessibilityLabel={t(totp ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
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
      </PressableScale>
    </AuthFrame>
  );
}
