import { isIdentityError } from "@academorix/identity";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import * as Haptics from "@/lib/haptics";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import type { AcademorixMessageKey } from "@/lib/message";

/*
 * Profile completion (spec 057 V.35): attach a verified phone number from the arrival journey.
 * The same Twilio Verify code as phone sign-in (WhatsApp first, SMS fallback); the server attaches
 * the number to the signed-in account only after the code checks out (`updatePhoneNumber`), and
 * refuses a number another account already has. The number is never logged or tracked.
 */

/** E.164, as the server's validator (`isE164` in services/platform/identity/phone-verify.ts). */
const E164 = /^\+[1-9]\d{7,14}$/;

/** The line under the form for a failed send / attach. */
export function attachPhoneErrorKey(e: unknown): AcademorixMessageKey {
  if (isIdentityError(e) && e.detail?.toUpperCase().includes("PHONE_NUMBER_EXIST"))
    return "mobile.arrival.profile.phone.taken";
  if (isIdentityError(e, "invalid_code")) return "mobile.arrival.profile.phone.wrongCode";
  if (isIdentityError(e, "rate_limited")) return "mobile.auth.error.rateLimited";
  if (isIdentityError(e, "network")) return "mobile.auth.error.network";
  return "mobile.auth.error.generic";
}

export function AttachPhone({ onAttached }: { onAttached: (phone: string) => void }) {
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AcademorixMessageKey | null>(null);

  const run = async (step: () => Promise<void>) => {
    setError(null);
    setPending(true);
    try {
      await step();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(attachPhoneErrorKey(e));
    } finally {
      setPending(false);
    }
  };

  const send = () => {
    const to = phone.replace(/[\s-]/g, "");
    if (!E164.test(to)) return setError("mobile.auth.phone.invalid");
    void run(async () => {
      await identity.requestPhoneCode({ phoneNumber: to });
      setPhone(to);
      setSent(true);
    });
  };

  const attach = () =>
    void run(async () => {
      await identity.attachPhone({ phoneNumber: phone, code });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onAttached(phone);
    });

  return (
    <View className="gap-3 rounded-lg bg-surface p-4" testID="arrival.profile.phone">
      <Text className="font-body-semibold text-base text-foreground">
        {t("mobile.arrival.profile.phone.add")}
      </Text>
      <Text className="font-body text-sm text-muted">
        {sent
          ? t("mobile.auth.phone.codeBody", { phone })
          : t("mobile.arrival.profile.phone.addHint")}
      </Text>
      <TextField isInvalid={!!error}>
        <Label className="font-body-semibold">
          {t(sent ? "mobile.auth.phone.code" : "mobile.auth.phone.number")}
        </Label>
        {sent ? (
          <Input
            testID="arrival.profile.phone.code"
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            maxLength={10}
            accessibilityLabel={t("mobile.auth.phone.code")}
            className="font-body"
            style={LTR_INPUT}
          />
        ) : (
          <Input
            testID="arrival.profile.phone.number"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            placeholder="+971501234567"
            accessibilityLabel={t("mobile.auth.phone.number")}
            className="font-body"
            style={LTR_INPUT}
          />
        )}
        {error ? <FieldError>{t(error)}</FieldError> : null}
      </TextField>
      <Button
        size="md"
        variant="secondary"
        isDisabled={pending || (sent && code.trim().length < 4)}
        testID={sent ? "arrival.profile.phone.attach" : "arrival.profile.phone.send"}
        accessibilityLabel={t(
          sent ? "mobile.arrival.profile.phone.verify" : "mobile.auth.phone.send",
        )}
        onPress={sent ? attach : send}
      >
        {pending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t(sent ? "mobile.arrival.profile.phone.verify" : "mobile.auth.phone.send")}
        </Button.Label>
      </Button>
      {sent ? (
        <Button
          size="md"
          variant="ghost"
          isDisabled={pending}
          accessibilityLabel={t("mobile.auth.phone.back")}
          onPress={() => {
            setSent(false);
            setCode("");
            setError(null);
          }}
        >
          <Button.Label className="font-body-semibold">{t("mobile.auth.phone.back")}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
