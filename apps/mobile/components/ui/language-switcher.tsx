import {
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  type LanguageRow,
} from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import { getLocales } from "expo-localization";
import { Button } from "heroui-native";
import { Check, ChevronRight, Globe } from "lucide-react-native";
import { useMemo, useState } from "react";
import { I18nManager, Modal, SectionList, Text, TextInput, View } from "react-native";

import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

import { Icon } from "./icon";
import { PressableScale } from "./press";

/*
 * THE language switcher on the phone (lead, 19 Nov, spec LANGUAGE-SWITCHER-SPEC.md; docs/standards/ui.md
 * "Language switcher"): a settings row (globe, "Language", the current language in its own name) that
 * opens a full-height sheet. The sheet draws the shared model of `@academorix/i18n`: a search field
 * FIXED at the top (native name, translated name, English name or code), a "Suggested" group (current,
 * academy, device) and "All languages", the native name first in its own script and direction, the
 * translated name muted. The current row carries the lime check at the end and the slanted lime bar at the
 * start, the only lime in the list. No flags, no regions, no "Beta". Choosing is immediate and closes the
 * sheet; the direction change and reload are `setLocale`'s (lib/i18n.tsx), the choice is saved there.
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

      <Modal
        animationType="slide"
        presentationStyle="pageSheet"
        visible={open}
        onRequestClose={close}
      >
        <View className="flex-1 bg-background">
          <View className="flex-row items-center gap-3 px-4 pt-4 pb-2">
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
              onPress={close}
            >
              <Button.Label className="font-body-semibold text-base text-foreground">
                {t("mobile.language.close")}
              </Button.Label>
            </Button>
          </View>
          <SectionList
            keyboardShouldPersistTaps="handled"
            sections={sections}
            keyExtractor={(r, i) => `${r.code}-${i}`}
            ListEmptyComponent={
              <Text className="px-4 py-6 font-body text-sm text-muted" accessibilityRole="text">
                {t("mobile.picker.noMatches")}
              </Text>
            }
            renderSectionHeader={({ section }) => (
              <View className="flex-row items-center gap-1.5 bg-background px-4 pt-3 pb-1">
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
                className="min-h-14 flex-row items-center gap-3 border-b border-separator px-4 py-2"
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
        </View>
      </Modal>
    </>
  );
}
