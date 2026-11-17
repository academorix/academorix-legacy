import * as Haptics from "@/lib/haptics";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, Skeleton, TextField } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Wordmark } from "@/components/brand/wordmark";
import { IllustrationPanel } from "@/components/ui/illustration-panel";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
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
 *
 * The look (mobile revamp B1, `MobileArrivalSignIn` frames 3 to 6): the accent tone pool behind the
 * top of the sheet, blocks arriving in order once, a skeleton card while the address is resolved,
 * a drawn "not found" panel when it is not, and the academy's card with its logo once it is.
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
    <View className="flex-1 bg-background">
      <ToneGlow testID="findAcademy.glow" height={240} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerStyle={SHEET_CONTENT}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
        testID="findAcademy.screen"
      >
        <Rise index={0} className="gap-1">
          <Title>{t("mobile.findAcademy.title")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.findAcademy.body")}</Text>
        </Rise>

        <Rise index={1}>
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
        </Rise>

        {slug ? (
          <AcademyMatch slug={slug} />
        ) : (
          <Rise index={2}>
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
          </Rise>
        )}
      </ScrollView>
    </View>
  );
}

/** Mounted only once a slug is submitted, so the hinted bootstrap is fetched on demand. */
function AcademyMatch({ slug }: { slug: string }) {
  const { t } = useI18n();
  const { output } = useAppTheme();
  const q = useAcademyHint(slug);

  // Loading: the card's own shape, so nothing jumps when the academy arrives.
  if (q.isLoading)
    return (
      <View
        testID="findAcademy.loading"
        accessible
        accessibilityLabel={t("console.state.loading")}
        accessibilityLiveRegion="polite"
        className="gap-5"
      >
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </View>
    );
  const academy = q.academy;
  if (!academy)
    return (
      <View testID="findAcademy.notFound" accessibilityLiveRegion="polite">
        <IllustrationPanel
          testID="findAcademy.notFoundPanel"
          compact
          illustration={q.isError ? "error" : "academy"}
          title={q.isError ? t("console.state.loadFailedBody") : t("mobile.findAcademy.notFound")}
          {...(q.isError ? {} : { description: t("mobile.findAcademy.notFoundHint") })}
        />
      </View>
    );

  const logo = academyLogoFor(academy, output.mode);
  const tile = academyLogoTile(academy, output.mode);
  return (
    <View testID="findAcademy.match" accessibilityLiveRegion="polite" className="gap-5">
      <Rise index={0}>
        <View className="items-center gap-3 rounded-2xl border border-border bg-surface p-5">
          {logo ? (
            <Image
              source={{ uri: logo }}
              contentFit="contain"
              style={{
                height: 56,
                width: 180,
                borderRadius: 8,
                backgroundColor: tile ?? undefined,
              }}
              accessibilityLabel={academy.name}
              accessible
            />
          ) : null}
          <Text
            accessibilityRole="header"
            className="text-center font-heading-semibold text-xl text-foreground"
          >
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
      </Rise>
      <Rise index={1}>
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
      </Rise>
    </View>
  );
}
