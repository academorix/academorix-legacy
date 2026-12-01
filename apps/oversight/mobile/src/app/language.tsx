import {
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  type LanguageRow,
} from "@academorix/i18n";
import * as Haptics from "expo-haptics";
import * as Localization from "expo-localization";
import { useRouter } from "expo-router";
import { SearchField, Separator, useThemeColor } from "heroui-native";
import { Check } from "lucide-react-native";
import { Fragment, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { SectionLabel } from "@/src/components/screen/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { LOCALE_INFO, isAppLocale, type AppLocale } from "@/src/functions/locales.function";

/*
 * The language switcher, the phone's form of the one switcher (apps/academorix/help/src/internal/standards/ui.md "Language
 * switcher"): a full-height sheet, the search field fixed at the top, a Suggested group (the
 * current language, the device's) and then every language; while a query is typed, one flat list.
 * A row is the language's own name in its own direction, then its name in the reader's language,
 * muted. The current row has the lime bar at its start and the lime check at its end: the only
 * lime in the list. No flags, no "Beta".
 *
 * Choosing a language of the other direction mirrors the app: `src/components/i18n/i18n.tsx` covers the screen and
 * reloads it laid out the new way.
 */

function Row({ row, onPick }: { row: LanguageRow; onPick: (code: string) => void }) {
  const { t } = useI18n();
  const accent = useThemeColor("accent");
  return (
    <Pressable
      accessibilityLabel={languageSpeech(row, t("oversight.mobile.language.selected"))}
      accessibilityRole="button"
      accessibilityState={{ selected: row.current }}
      className="min-h-11 flex-row items-center gap-3 pe-4 active:bg-default"
      onPress={() => onPick(row.code)}
    >
      <View
        className={`h-6 w-1 -skew-x-12 rounded-sm ${row.current ? "bg-accent" : "bg-transparent"}`}
      />
      <View className="flex-1 py-2">
        <Text
          className="font-body-medium text-base text-foreground"
          style={{ writingDirection: row.dir }}
        >
          {row.native}
        </Text>
        {row.translated ? (
          <Text className="font-body text-xs text-muted">{row.translated}</Text>
        ) : null}
      </View>
      {row.current ? <Check color={accent} size={20} /> : null}
    </Pressable>
  );
}

function Group({
  label,
  rows,
  onPick,
}: {
  label?: string;
  rows: LanguageRow[];
  onPick: (c: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <View className="gap-1">
      {label ? <SectionLabel>{label}</SectionLabel> : null}
      <View className="rounded-xl bg-surface">
        {rows.map((row, i) => (
          <Fragment key={row.code}>
            {i > 0 ? <Separator /> : null}
            <Row row={row} onPick={onPick} />
          </Fragment>
        ))}
      </View>
    </View>
  );
}

export default function LanguageSheet() {
  const { t, td, locale, offered, setLocale } = useI18n();
  const router = useRouter();
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const device = (() => {
      try {
        return Localization.getLocales().map((l) => l.languageTag);
      } catch {
        return [];
      }
    })();
    return languageGroups({
      locales: offered.map((code) => ({ code, ...LOCALE_INFO[code] })),
      current: locale,
      device,
      reader: locale,
      // The names in the reader's language come from the catalogue: the same words as the web.
      nameIn: (code) =>
        td(`oversight.language.${code}`, LOCALE_INFO[code as AppLocale]?.label ?? code),
    });
  }, [offered, locale, td]);
  const shown = filterLanguageGroups(groups, query);

  const pick = (code: string) => {
    if (!isAppLocale(code)) return;
    void Haptics.selectionAsync();
    router.back();
    if (code !== locale) setLocale(code);
  };

  return (
    <View className="flex-1 bg-background">
      <View className="gap-3 px-4 pb-3 pt-6">
        <Text accessibilityRole="header" className="font-heading text-xl text-foreground">
          {t("oversight.mobile.language.title")}
        </Text>
        <SearchField value={query} onChange={setQuery}>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input
              accessibilityLabel={t("oversight.mobile.language.search")}
              placeholder={t("oversight.mobile.language.search")}
            />
            <SearchField.ClearButton accessibilityLabel={t("oversight.mobile.language.clear")} />
          </SearchField.Group>
        </SearchField>
      </View>
      <ScrollView contentContainerClassName="gap-4 px-4 pb-10" keyboardShouldPersistTaps="handled">
        <Group
          label={t("oversight.mobile.language.suggested")}
          rows={shown.suggested}
          onPick={pick}
        />
        <Group
          label={query.trim() ? undefined : t("oversight.mobile.language.all")}
          rows={shown.all}
          onPick={pick}
        />
        {shown.all.length === 0 && shown.suggested.length === 0 ? (
          <Text className="py-6 text-center font-body text-sm text-muted">
            {t("oversight.mobile.language.noMatches")}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
