/*
 * The language pick (mobile revamp B1, board `MobileArrivalSignIn` frame 2): one list of the app's
 * languages, each in its own script with the English name under it, the current one marked with a
 * tick and the word "Current" in one pill (never colour alone), a beta language with its pill. It is the same
 * list in two places: the sheet that opens from the welcome screen (`LanguageButton`) and the
 * Language block in Settings, so the rows and their words are written once.
 *
 * Picking calls the app's one `setLocale` (the i18n provider writes the choice and, when the
 * direction changes, applies it); nothing is sent to a server from here. A language shows in its
 * own script, which never changes with the app language.
 */
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { BottomSheet } from "heroui-native";
import { Languages } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useSheetAnnouncement } from "@/src/functions/announce.function";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { isLanguageChange, languageRows } from "./language-list-model";

/** The languages the app offers; the QA pseudo-locales only in development builds. */
const languageList = () => ACADEMORIX_LOCALES.list({ includeQa: __DEV__ });

/** The rows. `testIDPrefix` keeps each place's selectors apart (`settings.language`, `welcome.language`). */
export function LanguageList({
  testIDPrefix,
  onPicked,
}: {
  testIDPrefix: string;
  /** Runs after a different language was picked (the sheet closes itself). */
  onPicked?: () => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const languages = languageRows(languageList(), locale);
  return (
    <View
      accessibilityRole="radiogroup"
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      {languages.map((l, i) => {
        const current = l.current;
        return (
          <PressableScale
            key={l.code}
            testID={`${testIDPrefix}.${l.code}`}
            accessibilityRole="radio"
            accessibilityLabel={t("mobile.settings.languageRow", {
              language: l.nativeLabel,
              state: current ? "current" : "other",
            })}
            accessibilityState={{ selected: current }}
            className={`min-h-14 flex-row items-center gap-3 px-4 py-2 ${
              i < languages.length - 1 ? "border-b border-separator" : ""
            }`}
            onPress={() => {
              if (!isLanguageChange(l)) return;
              void Haptics.selectionAsync();
              setLocale(l.code);
              onPicked?.();
            }}
          >
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{l.nativeLabel}</Text>
              {l.subLabel ? (
                <Text className="font-body text-sm text-muted">{l.subLabel}</Text>
              ) : null}
            </View>
            {l.beta ? <Pill label={t("common.languageBeta")} icon={null} /> : null}
            {current ? <Pill label={t("common.languageCurrent")} tone="success" /> : null}
          </PressableScale>
        );
      })}
    </View>
  );
}

/**
 * The welcome screen's language chip and the sheet it opens. The chip names the current language in
 * its own script; the sheet is a HeroUI `BottomSheet` (the picker on a short list of fixed choices).
 */
export function LanguageButton({ testID = "welcome.language" }: { testID?: string }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  useSheetAnnouncement(open, t("mobile.settings.language"));
  const current = ACADEMORIX_LOCALES.get(locale);
  return (
    <>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t("mobile.auth.language.button", { language: current.nativeLabel })}
        className="min-h-11 flex-row items-center gap-2 rounded-full bg-surface-secondary px-3"
        hitSlop={4}
        onPress={() => {
          void Haptics.selectionAsync();
          setOpen(true);
        }}
      >
        <Icon as={Languages} size={16} color="muted" />
        <Text className="font-body-semibold text-sm text-foreground">{current.nativeLabel}</Text>
      </PressableScale>
      <BottomSheet isOpen={open} onOpenChange={setOpen}>
        <BottomSheet.Portal>
          <BottomSheet.Overlay />
          <BottomSheet.Content snapPoints={["75%"]} enableDynamicSizing={false}>
            <BottomSheetScrollView
              contentContainerClassName="gap-4 pb-8"
              showsVerticalScrollIndicator={false}
            >
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1 gap-1">
                  <BottomSheet.Title className="font-heading-semibold text-xl">
                    {t("mobile.settings.language")}
                  </BottomSheet.Title>
                  <Text className="font-body text-sm text-muted">
                    {t("mobile.auth.language.body")}
                  </Text>
                </View>
                <BottomSheet.Close />
              </View>
              <LanguageList testIDPrefix={`${testID}.option`} onPicked={() => setOpen(false)} />
            </BottomSheetScrollView>
          </BottomSheet.Content>
        </BottomSheet.Portal>
      </BottomSheet>
    </>
  );
}
