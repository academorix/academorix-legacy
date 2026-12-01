import { isIdentityError } from "@academorix/identity";
import * as Haptics from "@/src/functions/haptics.function";
import { Button, LinkButton } from "heroui-native";
import { ChevronLeft } from "lucide-react-native";
import { useState } from "react";
import { Text } from "react-native";

import { CheckField } from "@/src/components/ui/check-field";
import { CodeField } from "@/src/components/ui/code-field";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useT } from "@/src/components/i18n/i18n";
import { useSession } from "@/src/components/session/session";
import { FormField } from "@/src/components/ui/form-field";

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
 *
 * ACA-2770 (board AuthFactor): "Don't ask again on this device for N days" sits under the app's code,
 * only while the server's realm policy offers it (`twoFactorRememberDays` > 0; never for an operator,
 * an official or an "always ask" role) and never with a backup code. Ticked, identity trusts this
 * phone after the code; its token stays in SecureStore.
 */
export function TwoFactorStep({ onBack }: { onBack: () => void }) {
  const t = useT();
  const { verifyTwoFactor, twoFactorRememberDays } = useSession();
  const [trust, setTrust] = useState(false);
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
      await verifyTwoFactor({
        factor,
        code,
        trustDevice: totp && trust && twoFactorRememberDays > 0,
      });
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
        <FormField
          label={t("auth.twoFactor.backupCode")}
          labelClassName="font-body-semibold"
          ltr
          error={error}
          testID="twoFactor.code"
          value={code}
          onChangeText={(v) => {
            setError(null);
            setCode(v);
          }}
          inputClassName="font-body text-lg tracking-widest"
          inputProps={{
            autoFocus: true,
            autoCapitalize: "none",
            autoComplete: "off",
            autoCorrect: false,
            keyboardType: "default",
            maxLength: 32,
            returnKeyType: "go",
            textContentType: "none",
            onSubmitEditing: () => void submit(),
          }}
        />
      )}
      {totp && twoFactorRememberDays > 0 ? (
        <CheckField
          testID="twoFactor.trust"
          checked={trust}
          onCheckedChange={setTrust}
          isDisabled={pending}
          accessibilityLabel={t("auth.twoFactor.trustDays", { days: twoFactorRememberDays })}
          className="min-h-11 flex-row items-center gap-3"
        >
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("auth.twoFactor.trustDays", { days: twoFactorRememberDays })}
          </Text>
        </CheckField>
      ) : null}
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
      <LinkButton
        size="sm"
        testID="twoFactor.switch"
        accessibilityLabel={t(totp ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
        className="h-auto min-h-11 self-center px-0"
        hitSlop={8}
        onPress={() => {
          setCode("");
          setError(null);
          setFactor(totp ? "backup_code" : "totp");
        }}
      >
        <LinkButton.Label className="font-body-semibold text-sm text-link">
          {t(totp ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
        </LinkButton.Label>
      </LinkButton>
    </AuthFrame>
  );
}
