import { Button, Separator, Surface, useThemeColor } from "heroui-native";
import { useRouter } from "expo-router";
import { Map as MapIcon, MapPin } from "lucide-react-native";
import { Fragment, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { ForwardChevron } from "@/src/components/icons/icons";

import { SectionLabel } from "@/src/components/screen/screen";
import { BandChip, LicenceChip, VisitStatusChip } from "@/src/components/status-chips/status-chips";
import type { AcademyItem } from "@/src/functions/academies.function";
import { isolate, useI18n } from "@/src/components/i18n/i18n";
import type { VisitItem } from "@/src/functions/visits.function";

/*
 * The record panes: what a list's row opens. The same component is the pane beside the list on a
 * tablet and the body of the pushed screen on a phone (src/app/academy/[id].tsx, src/app/visit/[id].tsx),
 * so both read the same.
 */

/** Label and value rows on one surface, with hairlines between (never cards inside a card). */
export function Facts({ rows }: { rows: readonly { label: string; value: ReactNode }[] }) {
  return (
    <Surface className="gap-0 p-0" variant="default">
      {rows.map((row, i) => (
        <Fragment key={row.label}>
          {i > 0 ? <Separator /> : null}
          <View
            accessible
            className="min-h-12 flex-row items-center justify-between gap-4 px-4 py-3"
          >
            <Text className="font-body text-sm text-muted">{row.label}</Text>
            {typeof row.value === "string" ? (
              <Text className="shrink text-end font-body-medium text-sm text-foreground">
                {row.value}
              </Text>
            ) : (
              row.value
            )}
          </View>
        </Fragment>
      ))}
    </Surface>
  );
}

function RecordFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-4"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Text
        accessibilityRole="header"
        className="font-heading-bold text-2xl uppercase text-foreground"
      >
        {title}
      </Text>
      {children}
    </ScrollView>
  );
}

function ShowOnMap({ focus }: { focus: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const color = useThemeColor("default-foreground");
  return (
    <Button
      accessibilityHint={t("oversight.mobile.record.showOnMapHint")}
      size="md"
      variant="secondary"
      onPress={() => router.navigate({ pathname: "/map", params: { focus } })}
    >
      <MapIcon color={color} size={18} />
      <Button.Label>{t("oversight.mobile.record.showOnMap")}</Button.Label>
    </Button>
  );
}

/**
 * The academy's published places, one row each: a press opens the map on that place. A row says
 * the place's name, never its coordinates (a reader cannot use them; the map shows where it is).
 */
function PlaceRows({ branches }: { branches: AcademyItem["branches"] }) {
  const { t, text } = useI18n();
  const router = useRouter();
  const muted = useThemeColor("muted");
  return (
    <Surface className="gap-0 p-0" variant="default">
      {branches.map((branch, i) => (
        <Fragment key={branch.id}>
          {i > 0 ? <Separator /> : null}
          <Pressable
            accessibilityHint={t("oversight.mobile.record.showOnMapHint")}
            accessibilityLabel={t("oversight.mobile.record.placeOnMap", {
              place: text(branch.name),
            })}
            accessibilityRole="button"
            className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-default"
            onPress={() => router.navigate({ pathname: "/map", params: { focus: branch.id } })}
          >
            <MapPin color={muted} size={18} />
            <Text className="flex-1 font-body-medium text-sm text-foreground" numberOfLines={2}>
              {text(branch.name)}
            </Text>
            <Text className="font-body text-xs text-muted">
              {t("oversight.mobile.record.showOnMapShort")}
            </Text>
            <ForwardChevron color={muted} size={16} />
          </Pressable>
        </Fragment>
      ))}
    </Surface>
  );
}

export function AcademyRecord({ item }: { item: AcademyItem }) {
  const { t, text, format } = useI18n();
  return (
    <RecordFrame title={text(item.academy.name)}>
      <View className="flex-row flex-wrap gap-2">
        <BandChip band={item.band} score={item.score} />
        <LicenceChip status={item.licence} />
      </View>
      <Facts
        rows={[
          {
            label: t("oversight.mobile.record.score"),
            value:
              item.score == null ? t("oversight.mobile.record.noScore") : format.number(item.score),
          },
          {
            label: t("oversight.mobile.record.branches"),
            value: format.number(item.branches.length),
          },
        ]}
      />
      <SectionLabel>{t("oversight.mobile.record.branchesSection")}</SectionLabel>
      <PlaceRows branches={item.branches} />
    </RecordFrame>
  );
}

export function VisitRecord({ item }: { item: VisitItem }) {
  const { t, td, text } = useI18n();
  const rows: { label: string; value: ReactNode }[] = [
    { label: t("oversight.mobile.record.time"), value: isolate(item.time) },
    {
      label: t("oversight.mobile.record.kind"),
      value: td(`oversight.visit.kind.${item.kind}`, item.kind),
    },
  ];
  if (item.order !== null)
    rows.push({ label: t("oversight.mobile.record.stop"), value: String(item.order) });
  if (item.number)
    rows.push({ label: t("oversight.mobile.record.number"), value: isolate(item.number) });
  if (item.branch)
    rows.push({ label: t("oversight.mobile.record.place"), value: text(item.branch) });
  return (
    <RecordFrame title={text(item.academy.name)}>
      <View className="flex-row flex-wrap gap-2">
        <VisitStatusChip status={item.status} />
      </View>
      <Facts rows={rows} />
      {item.noticeToAcademy === false ? (
        <Text className="font-body text-sm text-muted">
          {t("oversight.mobile.record.unannounced")}
        </Text>
      ) : null}
      {item.placeApproximate ? (
        <Text className="font-body text-sm text-muted">
          {t("oversight.mobile.record.approximate")}
        </Text>
      ) : null}
      <ShowOnMap focus={`visit:${item.id}`} />
    </RecordFrame>
  );
}
