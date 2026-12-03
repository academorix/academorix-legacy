import { useDayBrief } from "@academorix/oversight-api/react";
import { CalendarCheck, CalendarX } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { DayBriefCard } from "@/src/components/brief/brief";
import { EmptyState } from "@/src/components/empty-state/empty-state";
import { VisitRecord } from "@/src/components/records/records";
import { Loading, Screen, SectionLabel } from "@/src/components/screen/screen";
import { SplitView, usePaneSelection } from "@/src/components/split-view/split-view";
import { MarkGlyph, VisitStatusChip } from "@/src/components/status-chips/status-chips";
import { useDayVisits } from "@/src/functions/boards.function";
import { isolate, useI18n } from "@/src/components/i18n/i18n";
import { VISIT_MARK } from "@/src/functions/map-view.function";
import { daySummary, type VisitItem } from "@/src/functions/visits.function";

/*
 * Today: the official's home. The day brief first (M3, ACA-1331: approvals waiting, open alerts and
 * the queues they may see, urgent first), then the day's visits: an inspector's own route in the
 * order of the day; an official's visits of today in reach. On a tablet the chosen visit opens beside
 * the list (OM-M4); on a phone it is pushed as its own screen.
 */

function VisitRow({
  item,
  stop,
  selected,
  onPress,
}: {
  item: VisitItem;
  stop: number;
  selected: boolean;
  onPress: () => void;
}) {
  const { t, td, text } = useI18n();
  const mark = VISIT_MARK[item.status];
  const kind = td(`oversight.visit.kind.${item.kind}`, item.kind);
  const status = td(`oversight.visit.status.${item.status}`, item.status);
  return (
    <Pressable
      accessibilityHint={t("oversight.mobile.today.openHint")}
      accessibilityLabel={t("oversight.mobile.today.rowLabel", {
        stop,
        academy: text(item.academy.name),
        time: item.time,
        kind,
        status,
      })}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`min-h-16 flex-row items-center gap-3 rounded-xl px-3 py-3 active:bg-default ${
        selected ? "bg-accent-soft" : "bg-surface"
      }`}
      onPress={onPress}
    >
      <MarkGlyph icon={mark.icon} label={String(stop)} shape="circle" tone={mark.tone} />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground" numberOfLines={2}>
          {text(item.academy.name)}
        </Text>
        <Text className="font-body text-sm text-muted">{`${isolate(item.time)} · ${kind}`}</Text>
      </View>
      <VisitStatusChip status={item.status} />
    </Pressable>
  );
}

export default function Today() {
  const { t, format } = useI18n();
  const { visits, query, isInspector } = useDayVisits();
  const brief = useDayBrief();
  const { selected, open, twoPanes } = usePaneSelection(
    visits.map((v) => v.id),
    (id) => ({ pathname: "/visit/[id]", params: { id } }),
  );
  const chosen = visits.find((v) => v.id === selected) ?? null;
  const summary = daySummary(visits);
  const refresh = () => {
    void query.refetch();
    void brief.refetch();
  };

  const day = query.isPending ? (
    <Loading label={t("oversight.mobile.loading")} />
  ) : query.isError ? (
    <EmptyState
      action={{ label: t("oversight.mobile.tryAgain"), onPress: () => void query.refetch() }}
      body={t("oversight.mobile.loadFailedBody")}
      icon={CalendarX}
      title={t("oversight.mobile.loadFailedTitle")}
    />
  ) : visits.length === 0 ? (
    <EmptyState
      body={t(
        isInspector
          ? "oversight.mobile.today.emptyInspector"
          : "oversight.mobile.today.emptyOfficial",
      )}
      icon={CalendarCheck}
      title={t("oversight.mobile.today.emptyTitle")}
    />
  ) : (
    <>
      <View accessible className="gap-1 rounded-xl bg-surface px-4 py-3">
        <Text className="font-heading text-lg text-foreground">
          {t("oversight.mobile.today.progress", {
            done: format.number(summary.done),
            total: format.number(summary.total),
          })}
        </Text>
        <Text className="font-body text-sm text-muted">
          {isInspector
            ? t("oversight.mobile.today.yourRoute")
            : t("oversight.mobile.today.inReach")}
        </Text>
      </View>
      <SectionLabel>{t("oversight.mobile.today.visits")}</SectionLabel>
      <View className="gap-2">
        {visits.map((v, i) => (
          <VisitRow
            key={v.id}
            item={v}
            selected={twoPanes && v.id === selected}
            stop={v.order ?? i + 1}
            onPress={() => open(v.id)}
          />
        ))}
      </View>
    </>
  );

  const list = (
    <Screen onRefresh={refresh} refreshing={query.isRefetching || brief.isRefetching}>
      <DayBriefCard brief={brief.data} failed={brief.isError} isInspector={isInspector} />
      {day}
    </Screen>
  );

  return (
    <SplitView
      empty={
        <EmptyState
          body={t("oversight.mobile.today.chooseBody")}
          icon={CalendarCheck}
          title={t("oversight.mobile.today.chooseTitle")}
        />
      }
      list={list}
      record={chosen ? <VisitRecord item={chosen} /> : null}
    />
  );
}
