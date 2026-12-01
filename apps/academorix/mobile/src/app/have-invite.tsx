import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { OfflineNotice } from "@/src/components/onboarding/offline-notice";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { inviteRouteOf } from "@/src/functions/join-link.function";
import { AUTH_FORM_MAX_WIDTH } from "@/src/functions/layout.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { FormField } from "@/src/components/ui/form-field";

const SHEET_CONTENT = {
  width: "100%",
  maxWidth: AUTH_FORM_MAX_WIDTH + 40,
  alignSelf: "center",
} as const;

/**
 * "I have an invite" from the welcome screen (spec 057 V.32) — a formSheet: paste the link from
 * the invitation email, or type its code, and the existing invite landing (`app/join/[token]`)
 * opens. That screen asks the server; an unknown or expired code answers not-found there.
 *
 * The look (mobile revamp B3, `MobileArrivalInvite` frames 1, 14, 15): the accent tone pool behind
 * the top of the sheet, blocks arriving in order once, a quiet notice while offline, and the field
 * error (words and icon) for something that is not an invitation link or code. The invite code is
 * a long letters-and-digits token, so it stays a text field: `CodeField` is for digit codes.
 */
export default function HaveInvite() {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);

  const submit = () => {
    const route = inviteRouteOf(value);
    if (!route) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return setError(true);
    }
    void Haptics.selectionAsync();
    router.replace(route as `/join/${string}`);
  };

  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="haveInvite.glow" height={240} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerStyle={SHEET_CONTENT}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
        testID="haveInvite.screen"
      >
        <Rise index={0} className="gap-1">
          <Title>{t("mobile.haveInvite.title")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.haveInvite.body")}</Text>
        </Rise>

        <OfflineNotice
          testID="haveInvite.offline"
          title={t("mobile.auth.offline.title")}
          body={t("mobile.invite.offline.body")}
        />

        <Rise index={1}>
          <FormField
            label={t("mobile.haveInvite.label")}
            labelClassName="font-body-semibold"
            kind="url"
            required
            invalid={error}
            error={t("mobile.haveInvite.invalid")}
            testID="haveInvite.input"
            value={value}
            onChangeText={(v) => {
              setValue(v);
              setError(false);
            }}
            inputClassName="font-body"
            inputProps={{ autoFocus: true, returnKeyType: "go", onSubmitEditing: submit }}
          />
        </Rise>

        <Rise index={2}>
          <Button
            size="lg"
            testID="haveInvite.open"
            isDisabled={!value.trim()}
            onPress={submit}
            accessibilityLabel={t("mobile.haveInvite.open")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.haveInvite.open")}
            </Button.Label>
          </Button>
        </Rise>
      </ScrollView>
    </View>
  );
}
