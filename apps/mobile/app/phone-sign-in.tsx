import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { AuthFrame } from "@/components/auth/auth-frame";
import { TwoFactorStep } from "@/components/auth/two-factor-step";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { authErrorKey } from "@/lib/auth-errors";
import { identity } from "@/lib/identity";
import { LTR_INPUT, useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/** E.164, as the server's validator (`isE164` in services/platform/identity/phone-verify.ts). */
const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Phone sign-in for families (backlog 13.3): number, then the one-time code Twilio Verify sends
 * (WhatsApp first, SMS fallback). The server answers the same for unknown numbers, so this screen
 * never says whether one has an account; limits and single use are the server's. Staff accounts
 * still need their second factor, which the code step hands over to.
 */
export default function PhoneSignIn() {
  const t = useT();
  const { signInWith } = useSession();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [twoFactor, setTwoFactor] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    const key = authErrorKey(e, "phone");
    if (key) setError(t(key));
  };

  const send = async () => {
    const to = phone.replace(/[\s-]/g, "");
    if (!E164.test(to)) return setError(t("mobile.auth.phone.invalid"));
    setError(null);
    setPending(true);
    try {
      await identity.requestPhoneCode({ phoneNumber: to });
      setPhone(to);
      setSent(true);
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  };

  const verify = async () => {
    setError(null);
    setPending(true);
    try {
      const r = await signInWith("phone", () =>
        identity.verifyPhoneCode({ phoneNumber: phone, code }),
      );
      if (r === "two_factor") setTwoFactor(true);
      else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  };

  const back = () => {
    if (!sent) return router.back();
    setSent(false);
    setCode("");
  };

  if (twoFactor) return <TwoFactorStep onBack={() => router.replace("/sign-in")} />;

  return (
    <AuthFrame>
      <View className="gap-4 pt-10" testID="phoneSignIn.screen">
        <Text
          accessibilityRole="header"
          className="font-display text-3xl uppercase text-foreground"
        >
          {sent ? t("mobile.auth.phone.codeTitle") : t("mobile.auth.phone.title")}
        </Text>
        <Text className="font-body text-base leading-6 text-muted">
          {sent ? t("mobile.auth.phone.codeBody", { phone }) : t("mobile.auth.phone.body")}
        </Text>
        <TextField isInvalid={!!error}>
          <Label className="font-body-semibold">
            {sent ? t("mobile.auth.phone.code") : t("mobile.auth.phone.number")}
          </Label>
          <Input
            testID={sent ? "phoneSignIn.code" : "phoneSignIn.number"}
            value={sent ? code : phone}
            onChangeText={(v) => {
              setError(null);
              if (sent) setCode(v);
              else setPhone(v);
            }}
            placeholder={sent ? "123456" : "+971501234567"} // i18n-ignore: example values, not copy
            keyboardType={sent ? "number-pad" : "phone-pad"}
            autoComplete={sent ? "sms-otp" : "tel"}
            textContentType={sent ? "oneTimeCode" : "telephoneNumber"}
            style={LTR_INPUT}
            className="font-body"
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </TextField>
        <Button
          testID="phoneSignIn.submit"
          size="lg"
          isDisabled={pending || !(sent ? code.trim() : phone.trim())}
          onPress={() => void (sent ? verify() : send())}
        >
          {pending ? (
            <ButtonSpinner />
          ) : (
            <Button.Label className="font-body-semibold">
              {sent ? t("mobile.auth.phone.verify") : t("mobile.auth.phone.send")}
            </Button.Label>
          )}
        </Button>
        <Button testID="phoneSignIn.back" size="lg" variant="ghost" onPress={back}>
          <Button.Label className="font-body-semibold">
            {sent ? t("mobile.auth.phone.back") : t("mobile.auth.magic.back")}
          </Button.Label>
        </Button>
      </View>
    </AuthFrame>
  );
}
