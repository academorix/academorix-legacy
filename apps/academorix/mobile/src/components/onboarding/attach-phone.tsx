import { DEFAULT_PHONE_CODE_LENGTH, isIdentityError } from "@academorix/identity";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { identity } from "@/src/functions/identity.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Profile completion (spec 057 V.35): attach a verified phone number from the arrival journey.
 * The same Twilio Verify code as phone sign-in (WhatsApp first, SMS fallback); the server attaches
 * the number to the signed-in account only after the code checks out (`updatePhoneNumber`), and
 * refuses a number another account already has. The number is never logged or tracked.
 * ACA-721: the code field takes as many digits as the server says the code has (`codeLength`).
 */

/** E.164, as the server's validator (`isE164` in services/platform/identity/accounts/src/modules/identity/services/phone-verify.service.ts). */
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
  const [codeLength, setCodeLength] = useState(DEFAULT_PHONE_CODE_LENGTH);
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
      const challenge = await identity.requestPhoneCode({ phoneNumber: to });
      setCodeLength(challenge.codeLength);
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
      <FormField
        label={t(sent ? "mobile.auth.phone.code" : "mobile.auth.phone.number")}
        labelClassName="font-body-semibold"
        kind={sent ? "text" : "phone"}
        ltr
        error={error ? t(error) : undefined}
        invalid={!!error}
        testID={sent ? "arrival.profile.phone.code" : "arrival.profile.phone.number"}
        value={sent ? code : phone}
        onChangeText={sent ? setCode : setPhone}
        placeholder={sent ? undefined : "+971501234567"}
        accessibilityLabel={t(sent ? "mobile.auth.phone.code" : "mobile.auth.phone.number")}
        inputClassName="font-body"
        inputProps={
          sent
            ? {
                keyboardType: "number-pad",
                autoComplete: "sms-otp",
                textContentType: "oneTimeCode",
                maxLength: codeLength,
              }
            : undefined
        }
      />
      <Button
        size="md"
        variant="secondary"
        isDisabled={pending || (sent && code.trim().length !== codeLength)}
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
