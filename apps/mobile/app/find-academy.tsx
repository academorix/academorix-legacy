import * as Haptics from "@/lib/haptics";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, Spinner, TextField } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Wordmark } from "@/components/brand/wordmark";
import { Title } from "@/components/ui/typography";
import { academyLogoFor, academyLogoTile, workspaceSlugOf } from "@/lib/academy-address";
import { useAcademyHint } from "@/components/auth/academy-hint";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { AUTH_FORM_MAX_WIDTH } from "@/lib/layout";
import { verticalScrollProps } from "@/lib/scroll";
import { useAppTheme } from "@/lib/theme-runtime";

const SHEET_CONTENT = {
  width: "100%",
  maxWidth: AUTH_FORM_MAX_WIDTH + 40,
  alignSelf: "center",
} as const;

/**
 * "Find my academy" from the welcome screen (spec 057 V.32) — a formSheet: the academy's web
 * address becomes the bootstrap `workspace` hint, and the public branding it resolves (logo and
 * name, "Powered by Academorix", spec 057 §4.6) is shown before sign-in. An unknown address gets
 * the same "not found" as any other miss; nothing about it is disclosed.
 */
export default function FindAcademy() {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const submit = () => {
    const next = workspaceSlugOf(value);
    if (!next) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return setInvalid(true);
    }
    void Haptics.selectionAsync();
    setSlug(next);
  };

  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerStyle={SHEET_CONTENT}
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
      testID="findAcademy.screen"
    >
      <View className="gap-1">
        <Title>{t("mobile.findAcademy.title")}</Title>
        <Text className="font-body text-sm text-muted">{t("mobile.findAcademy.body")}</Text>
      </View>

      <TextField isInvalid={invalid} isRequired>
        <Label className="font-body-semibold">{t("mobile.findAcademy.label")}</Label>
        <Input
          testID="findAcademy.input"
          value={value}
          onChangeText={(v) => {
            setValue(v);
            setInvalid(false);
            setSlug(null);
          }}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="youracademy.academorix.com" // i18n-ignore: example address, not copy
          style={LTR_INPUT}
          returnKeyType="search"
          onSubmitEditing={submit}
          className="font-body"
        />
        {invalid ? <FieldError>{t("mobile.findAcademy.invalid")}</FieldError> : null}
      </TextField>

      {slug ? (
        <AcademyMatch slug={slug} />
      ) : (
        <Button
          size="lg"
          testID="findAcademy.search"
          isDisabled={!value.trim()}
          onPress={submit}
          accessibilityLabel={t("mobile.findAcademy.search")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.findAcademy.search")}
          </Button.Label>
        </Button>
      )}
    </ScrollView>
  );
}

/** Mounted only once a slug is submitted, so the hinted bootstrap is fetched on demand. */
function AcademyMatch({ slug }: { slug: string }) {
  const { t } = useI18n();
  const { output } = useAppTheme();
  const q = useAcademyHint(slug);

  if (q.isLoading) return <Spinner accessibilityLabel={t("console.state.loading")} />;
  const academy = q.academy;
  if (!academy)
    return (
      <Text
        testID="findAcademy.notFound"
        accessibilityLiveRegion="polite"
        className="font-body text-base text-foreground"
      >
        {q.isError ? t("console.state.loadFailedBody") : t("mobile.findAcademy.notFound")}
      </Text>
    );

  const logo = academyLogoFor(academy, output.mode);
  const tile = academyLogoTile(academy, output.mode);
  return (
    <View testID="findAcademy.match" accessibilityLiveRegion="polite" className="gap-5">
      <View className="items-center gap-3 rounded-2xl bg-surface p-5">
        {logo ? (
          <Image
            source={{ uri: logo }}
            contentFit="contain"
            style={{ height: 56, width: 180, borderRadius: 8, backgroundColor: tile ?? undefined }}
            accessibilityLabel={academy.name}
            accessible
          />
        ) : null}
        <Text accessibilityRole="header" className="font-heading-semibold text-xl text-foreground">
          {academy.name}
        </Text>
        <View
          accessible
          accessibilityLabel={`${t("theming.poweredBy")} Academorix`}
          className="flex-row items-center gap-2"
        >
          <Text className="font-body text-xs text-muted">{t("theming.poweredBy")}</Text>
          <Wordmark height={14} />
        </View>
      </View>
      <Button
        size="lg"
        testID="findAcademy.continue"
        onPress={() => {
          void Haptics.selectionAsync();
          router.replace({ pathname: "/sign-in", params: { academy: academy.slug } });
        }}
        accessibilityLabel={t("mobile.findAcademy.continue")}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.findAcademy.continue")}
        </Button.Label>
      </Button>
    </View>
  );
}
