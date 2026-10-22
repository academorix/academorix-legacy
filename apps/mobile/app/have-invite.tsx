import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Title } from "@/components/ui/typography";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { inviteRouteOf } from "@/lib/join-link";
import { AUTH_FORM_MAX_WIDTH } from "@/lib/layout";
import { verticalScrollProps } from "@/lib/scroll";

const SHEET_CONTENT = {
  width: "100%",
  maxWidth: AUTH_FORM_MAX_WIDTH + 40,
  alignSelf: "center",
} as const;

/**
 * "I have an invite" from the welcome screen (spec 057 V.32) — a formSheet: paste the link from
 * the invitation email, or type its code, and the existing invite landing (`app/join/[token]`)
 * opens. That screen asks the server; an unknown or expired code answers not-found there.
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
    <ScrollView
      {...verticalScrollProps()}
      contentContainerStyle={SHEET_CONTENT}
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
      testID="haveInvite.screen"
    >
      <View className="gap-1">
        <Title>{t("mobile.haveInvite.title")}</Title>
        <Text className="font-body text-sm text-muted">{t("mobile.haveInvite.body")}</Text>
      </View>

      <TextField isInvalid={error} isRequired>
        <Label className="font-body-semibold">{t("mobile.haveInvite.label")}</Label>
        <Input
          testID="haveInvite.input"
          value={value}
          onChangeText={(v) => {
            setValue(v);
            setError(false);
          }}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={LTR_INPUT}
          returnKeyType="go"
          onSubmitEditing={submit}
          className="font-body"
        />
        {error ? <FieldError>{t("mobile.haveInvite.invalid")}</FieldError> : null}
      </TextField>

      <Button
        size="lg"
        testID="haveInvite.open"
        isDisabled={!value.trim()}
        onPress={submit}
        accessibilityLabel={t("mobile.haveInvite.open")}
      >
        <Button.Label className="font-body-semibold">{t("mobile.haveInvite.open")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
