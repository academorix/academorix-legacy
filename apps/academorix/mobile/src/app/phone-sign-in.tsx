import * as Haptics from "@/src/functions/haptics.function";
import { DEFAULT_PHONE_CODE_LENGTH } from "@academorix/identity";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text } from "react-native";

import { AuthFrame } from "@/src/components/auth/auth-frame";
import { TwoFactorStep } from "@/src/components/auth/two-factor-step";
import { AuthOfflineNotice } from "@/src/components/auth/offline-notice";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CodeField } from "@/src/components/ui/code-field";
import { Rise } from "@/src/components/ui/rise";
import { authErrorKey } from "@/src/functions/auth-errors.function";
import { identity } from "@/src/functions/identity.function";
import { useT } from "@/src/components/i18n/i18n";
import { useSession } from "@/src/components/session/session";
import { FormField } from "@/src/components/ui/form-field";

/** E.164, as the server's validator (`isE164` in services/platform/identity/accounts/src/modules/identity/services/phone-verify.service.ts). */
const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Phone sign-in for families (backlog 13.3): number, then the one-time code Twilio Verify sends
 * (WhatsApp first, SMS fallback). The server answers the same for unknown numbers, so this screen
 * never says whether one has an account; limits and single use are the server's. Staff accounts
 * still need their second factor, which the code step hands over to.
 *
 * The look (mobile revamp B2, `MobileArrivalSignIn` frames 9 to 11): on the Auth Frame's tone pool,
 * the words and the form arriving in order once; the number in a left-to-right field in any
 * language (Arabic reads right to left around it); the one-time code in the kit's `CodeField`,
 * one cell per digit, shaking once with an icon and words when the server says the code is wrong.
 * The button still sends it; nothing is submitted on its own. ACA-721: the number of cells is the
 * `codeLength` the server answers with the code (the SMS Verify service's length), six by default.
 */

export default function PhoneSignIn() {
  const t = useT();
  const { signInWith } = useSession();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeLength, setCodeLength] = useState(DEFAULT_PHONE_CODE_LENGTH);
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
      const challenge = await identity.requestPhoneCode({ phoneNumber: to });
      setCodeLength(challenge.codeLength);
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
    <AuthFrame held={sent}>
      <AuthOfflineNotice />
      <Rise index={0} className="gap-4 pt-10" testID="phoneSignIn.screen">
        <Text
          accessibilityRole="header"
          className="font-display text-3xl uppercase text-foreground"
        >
          {sent ? t("mobile.auth.phone.codeTitle") : t("mobile.auth.phone.title")}
        </Text>
        <Text className="font-body text-base leading-6 text-muted">
          {sent ? t("mobile.auth.phone.codeBody", { phone }) : t("mobile.auth.phone.body")}
        </Text>
        {sent ? (
          <CodeField
            testID="phoneSignIn.code"
            length={codeLength}
            value={code}
            onChange={(next) => {
              setError(null);
              setCode(next);
            }}
            status={error ? "error" : "idle"}
            {...(error ? { errorMessage: error } : {})}
            label={t("mobile.auth.phone.code")}
            autoFocus
            disabled={pending}
          />
        ) : (
          <FormField
            label={t("mobile.auth.phone.number")}
            labelClassName="font-body-semibold"
            kind="phone"
            error={error}
            testID="phoneSignIn.number"
            value={phone}
            onChangeText={(v) => {
              setError(null);
              setPhone(v);
            }}
            placeholder="+971501234567" // i18n-ignore: example value, not copy
            inputClassName="font-body"
          />
        )}
        <Button
          testID="phoneSignIn.submit"
          size="lg"
          isDisabled={pending || !(sent ? code.length === codeLength : phone.trim())}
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
      </Rise>
    </AuthFrame>
  );
}
