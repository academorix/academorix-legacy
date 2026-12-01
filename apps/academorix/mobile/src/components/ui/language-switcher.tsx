import {
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  type LanguageRow,
} from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import { BottomSheetSectionList } from "@gorhom/bottom-sheet";
import { getLocales } from "expo-localization";
import { BottomSheet, Button } from "heroui-native";
import { Check, ChevronRight, Globe, Search } from "lucide-react-native";
import { useMemo, useState } from "react";
import { I18nManager, Text, TextInput, View } from "react-native";

import { useSheetAnnouncement } from "@/src/functions/announce.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { Empty } from "./empty";
import { Icon } from "./icon";
import { PressableScale } from "./press";

/*
 * THE language switcher on the phone (lead, 19 Nov, spec LANGUAGE-SWITCHER-SPEC.md; apps/academorix/docs/src/internal/standards/ui.md
 * "Language switcher"): a settings row (globe, "Language", the current language in its own name) that
 * opens a full-height sheet. The sheet draws the shared model of `@academorix/i18n`: a search field
 * FIXED at the top (native name, translated name, English name or code), a "Suggested" group (current,
 * academy, device) and "All languages", the native name first in its own script and direction, the
 * translated name muted. The current row carries the lime check at the end and the slanted lime bar at the
 * start, the only lime in the list. No flags, no regions, no "Beta". Choosing is immediate and closes the
 * sheet; the direction change and reload are `setLocale`'s (src/components/i18n/i18n.tsx), the choice is saved there.
 * The sheet is HeroUI Native's BottomSheet (spring in, drag to dismiss, interruptible), not React
 * Native's Modal (4.34: no new RN Modal sheets).
 */

type Section = { key: "suggested" | "all"; title: string; data: LanguageRow[] };

export function LanguageSwitcher({
  academy,
  testID,
  value,
  onSelect,
}: {
  /** The academy's language, inside an academy. */
  academy?: string | null;
  testID?: string;
  /** A choice not applied yet (the first-run step records it and applies it on Continue). */
  value?: string;
  /** Called instead of switching the app at once (the first-run step). */
  onSelect?: (code: string) => void;
}) {
  const { t, locale: appLocale, setLocale } = useI18n();
  const locale = (value ?? appLocale) as typeof appLocale;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const locales = useMemo(() => ACADEMORIX_LOCALES.list({ includeQa: false }), []);
  const groups = useMemo(
    () =>
      languageGroups({
        locales,
        current: locale,
        academy,
        device: open ? getLocales().map((l) => l.languageTag) : [],
      }),
    [locales, locale, academy, open],
  );
  const shown = filterLanguageGroups(groups, query);
  const sections: Section[] = [
    ...(shown.suggested.length
      ? [
          {
            key: "suggested" as const,
            title: t("mobile.language.suggested"),
            data: shown.suggested,
          },
        ]
      : []),
    ...(shown.all.length
      ? [{ key: "all" as const, title: t("mobile.language.all"), data: shown.all }]
      : []),
  ];
  const current = groups.all.find((r) => r.code === locale);
  const lean = I18nManager.isRTL ? "12deg" : "-12deg";

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  useSheetAnnouncement(open, t("mobile.settings.language"));

  return (
    <>
      <PressableScale
        accessibilityLabel={t("mobile.language.of", { language: current?.native ?? locale })}
        accessibilityRole="button"
        className="min-h-12 flex-row items-center gap-3 rounded-md bg-surface px-4 py-3"
        testID={testID ?? "language"}
        onPress={() => setOpen(true)}
      >
        <Icon as={Globe} color="muted" size={20} />
        <Text className="flex-1 font-body-semibold text-base text-foreground">
          {t("mobile.settings.language")}
        </Text>
        <Text className="font-body text-base text-muted" lang={locale}>
          {current?.native ?? locale}
        </Text>
        <Icon as={ChevronRight} color="muted" mirror size={18} />
      </PressableScale>

      <BottomSheet
        isOpen={open}
        onOpenChange={(next) => {
          if (next) setOpen(true);
          else close();
        }}
      >
        <BottomSheet.Portal>
          <BottomSheet.Overlay />
          <BottomSheet.Content snapPoints={["92%"]} enableDynamicSizing={false}>
            <BottomSheet.Title className="pb-2 font-heading-semibold text-xl">
              {t("mobile.settings.language")}
            </BottomSheet.Title>
            <View className="flex-row items-center gap-3 pb-2">
              <TextInput
                accessibilityLabel={t("mobile.language.search")}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 flex-1 rounded-md border border-separator bg-surface px-3 font-body text-base text-foreground"
                placeholder={t("mobile.language.search")}
                returnKeyType="search"
                value={query}
                onChangeText={setQuery}
              />
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11"
                accessibilityLabel={t("mobile.language.close")}
                testID={`${testID ?? "language"}.close`}
                onPress={close}
              >
                <Button.Label className="font-body-semibold text-base text-foreground">
                  {t("mobile.language.close")}
                </Button.Label>
              </Button>
            </View>
            <BottomSheetSectionList
              keyboardShouldPersistTaps="handled"
              stickySectionHeadersEnabled={false}
              showsVerticalScrollIndicator={false}
              sections={sections}
              keyExtractor={(r, i) => `${r.code}-${i}`}
              ListEmptyComponent={
                <Empty
                  compact
                  icon={Search}
                  testID="picker.language.empty"
                  title={t("mobile.picker.noMatches")}
                />
              }
              renderSectionHeader={({ section }) => (
                <View className="flex-row items-center gap-1.5 px-1 pt-3 pb-1">
                  <Text className="font-body-semibold text-xs text-accent">/</Text>
                  <Text className="font-body-semibold text-xs tracking-widest text-muted uppercase">
                    {section.title}
                  </Text>
                </View>
              )}
              renderItem={({ item }) => (
                <PressableScale
                  accessibilityLabel={languageSpeech(item, t("mobile.language.selected"))}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: item.current }}
                  className="min-h-14 flex-row items-center gap-3 border-b border-separator px-3 py-2"
                  testID={`${testID ?? "language"}.${item.code}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    close();
                    if (item.code === locale) return;
                    if (onSelect) onSelect(item.code);
                    else setLocale(item.code as typeof locale);
                  }}
                >
                  {item.current ? (
                    <View
                      className="absolute inset-y-2 start-0 w-1 rounded-full bg-accent"
                      style={{ transform: [{ skewX: lean }] }}
                    />
                  ) : null}
                  <View className="flex-1">
                    <Text
                      className="font-body text-base text-foreground"
                      lang={item.code}
                      style={{ writingDirection: item.dir }}
                    >
                      {item.native}
                    </Text>
                    {item.translated ? (
                      <Text className="font-body text-sm text-muted">{item.translated}</Text>
                    ) : null}
                  </View>
                  {item.current ? <Icon as={Check} color="accent" size={18} /> : null}
                </PressableScale>
              )}
            />
          </BottomSheet.Content>
        </BottomSheet.Portal>
      </BottomSheet>
    </>
  );
}
