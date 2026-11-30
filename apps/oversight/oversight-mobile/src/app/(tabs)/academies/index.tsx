import { SearchField } from "heroui-native";
import { Building2, SearchX, ServerCrash } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { EmptyState } from "@/src/components/empty-state/empty-state";
import { AcademyRecord } from "@/src/components/records/records";
import { Loading, Screen } from "@/src/components/screen/screen";
import { SplitView, usePaneSelection } from "@/src/components/split-view/split-view";
import { LicenceChip, MarkGlyph } from "@/src/components/status-chips/status-chips";
import { filterAcademies, type AcademyItem } from "@/src/functions/academies.function";
import { useAcademyItems } from "@/src/functions/boards.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { BAND_MARK } from "@/src/functions/map-view.function";

/*
 * Academies: the academies in reach the official may open by name, each with its band (by shape,
 * icon and word) and its licence. On a tablet the chosen academy opens beside the list (OM-M4).
 */

function AcademyRow({
  item,
  selected,
  onPress,
}: {
  item: AcademyItem;
  selected: boolean;
  onPress: () => void;
}) {
  const { t, td, text, band, format } = useI18n();
  const mark = BAND_MARK[item.band];
  const bandWord = band(item.band);
  return (
    <Pressable
      accessibilityHint={t("oversight.mobile.academies.openHint")}
      accessibilityLabel={t("oversight.mobile.academies.rowLabel", {
        academy: text(item.academy.name),
        band: bandWord,
        licence: td(`oversight.licence.status.${item.licence}`, item.licence),
      })}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`min-h-16 flex-row items-center gap-3 rounded-xl px-3 py-3 active:bg-default ${
        selected ? "bg-accent-soft" : "bg-surface"
      }`}
      onPress={onPress}
    >
      <MarkGlyph icon={mark.icon} shape={mark.shape} tone={mark.tone} />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground" numberOfLines={2}>
          {text(item.academy.name)}
        </Text>
        <Text className="font-body text-sm text-muted">
          {item.score == null ? bandWord : `${bandWord} · ${format.number(item.score)}`}
        </Text>
      </View>
      <LicenceChip status={item.licence} />
    </Pressable>
  );
}

export default function Academies() {
  const { t } = useI18n();
  const { items, query } = useAcademyItems();
  const [search, setSearch] = useState("");
  const shown = useMemo(() => filterAcademies(items, search), [items, search]);
  const { selected, open, twoPanes } = usePaneSelection(
    shown.map((i) => i.id),
    (id) => ({ pathname: "/academy/[id]", params: { id } }),
  );
  const chosen = shown.find((i) => i.id === selected) ?? null;

  const list = query.isPending ? (
    <Loading label={t("oversight.mobile.loading")} />
  ) : query.isError ? (
    <EmptyState
      action={{ label: t("oversight.mobile.tryAgain"), onPress: () => void query.refetch() }}
      body={t("oversight.mobile.loadFailedBody")}
      icon={ServerCrash}
      title={t("oversight.mobile.loadFailedTitle")}
    />
  ) : (
    <Screen onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
      <SearchField value={search} onChange={setSearch}>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input
            accessibilityLabel={t("oversight.mobile.academies.search")}
            placeholder={t("oversight.mobile.academies.search")}
          />
          <SearchField.ClearButton accessibilityLabel={t("oversight.mobile.academies.clear")} />
        </SearchField.Group>
      </SearchField>
      {shown.length === 0 ? (
        <EmptyState
          body={t(
            search.trim()
              ? "oversight.mobile.academies.noMatchBody"
              : "oversight.mobile.academies.emptyBody",
          )}
          icon={search.trim() ? SearchX : Building2}
          title={t(
            search.trim()
              ? "oversight.mobile.academies.noMatchTitle"
              : "oversight.mobile.academies.emptyTitle",
          )}
        />
      ) : (
        <View className="gap-2">
          {shown.map((item) => (
            <AcademyRow
              key={item.id}
              item={item}
              selected={twoPanes && item.id === selected}
              onPress={() => open(item.id)}
            />
          ))}
        </View>
      )}
    </Screen>
  );

  return (
    <SplitView
      empty={
        <EmptyState
          body={t("oversight.mobile.academies.chooseBody")}
          icon={Building2}
          title={t("oversight.mobile.academies.chooseTitle")}
        />
      }
      list={list}
      record={chosen ? <AcademyRecord item={chosen} /> : null}
    />
  );
}
