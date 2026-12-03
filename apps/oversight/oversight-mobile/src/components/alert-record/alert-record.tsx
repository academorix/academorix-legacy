import type { AlertLevel, AlertRow as AlertRowData } from "@academorix/oversight-api";
import { useAcknowledgeAlert } from "@academorix/oversight-api/react";
import * as Haptics from "expo-haptics";
import { Button, useThemeColor, useToast } from "heroui-native";
import {
  CheckCheck,
  Info,
  Monitor,
  OctagonAlert,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react-native";
import { useCallback } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { ForwardChevron } from "@/src/components/icons/icons";
import { Facts } from "@/src/components/records/records";
import { WordChip } from "@/src/components/work/work";
import {
  alertActions,
  alertDetailKey,
  alertValues,
  alertWhere,
  LEVEL_TONE,
} from "@/src/functions/alerts.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * An alert on the phone (M3, ACA-1331): its row in the list and its record, the same component
 * beside the list on a tablet and as the pushed screen on a phone. An alert names an academy, a
 * place or neither, never a child: a safeguarding alert shows only that it exists to anyone but the
 * safeguarding lead. What the official may do is the row's own `can`: the phone acknowledges;
 * dismissing is the console's work (board OversightOfficialHome frame 5), so an alert the official
 * may dismiss says only where to do it (ACA-3950).
 */

const LEVEL_ICON: Readonly<Record<AlertLevel, LucideIcon>> = {
  serious: OctagonAlert,
  warning: TriangleAlert,
  info: Info,
};

/** The words of an alert: its title, its second line, where it is, its level. */
export function useAlertWords() {
  const { t, td, text, format } = useI18n();
  const date = useCallback((iso: string) => format.date(iso), [format]);
  return {
    title: (a: AlertRowData) =>
      td(
        `oversight.alerts.title.${a.signal}`,
        t("oversight.alert.generic.title"),
        alertValues(a.params, date),
      ),
    detail: (a: AlertRowData) => td(alertDetailKey(a), "", alertValues(a.params, date)),
    where: (a: AlertRowData) => {
      const where = alertWhere(a);
      if (where.kind === "restricted") return t("oversight.alerts.notShown");
      if (where.kind === "academy") return text(where.academy.name);
      if (where.kind === "academies")
        return t("oversight.alerts.academiesCount", { count: where.count });
      return t("oversight.alerts.notInRegister");
    },
    level: (level: AlertLevel) => td(`oversight.level.${level}`, level),
  };
}

/** An alert's level as an icon and a word on a chip, never colour alone. */
export function AlertLevelChip({ level }: { level: AlertLevel }) {
  const words = useAlertWords();
  return <WordChip icon={LEVEL_ICON[level]} label={words.level(level)} tone={LEVEL_TONE[level]} />;
}

export function AlertListRow({
  alert,
  selected,
  onPress,
}: {
  alert: AlertRowData;
  selected: boolean;
  onPress: () => void;
}) {
  const { t, format } = useI18n();
  const words = useAlertWords();
  const muted = useThemeColor("muted");
  const title = words.title(alert);
  const where = words.where(alert);
  const since = t("oversight.mobile.alerts.since", { date: format.date(alert.since) });
  return (
    <Pressable
      accessibilityHint={t("oversight.mobile.alerts.openHint")}
      accessibilityLabel={[words.level(alert.level), title, where, since].join(", ")}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`min-h-16 flex-row items-center gap-3 rounded-xl px-4 py-3 active:bg-default ${
        selected ? "bg-accent-soft" : "bg-surface"
      }`}
      onPress={onPress}
    >
      <View className="flex-1 gap-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <AlertLevelChip level={alert.level} />
          {alert.acknowledged ? (
            <WordChip icon={CheckCheck} label={t("oversight.alerts.acknowledged")} tone="default" />
          ) : null}
        </View>
        <Text className="font-body-semibold text-base text-foreground" numberOfLines={2}>
          {title}
        </Text>
        <Text className="font-body text-sm text-muted" numberOfLines={2}>
          {`${where} · ${since}`}
        </Text>
      </View>
      <ForwardChevron color={muted} />
    </Pressable>
  );
}

/** The record of one alert: acknowledge when the row says so, and where to dismiss it. */
export function AlertRecord({ alert }: { alert: AlertRowData }) {
  const { t, text, format } = useI18n();
  const { toast } = useToast();
  const words = useAlertWords();
  const acknowledge = useAcknowledgeAlert();
  const accent = useThemeColor("accent-soft-foreground");
  const detail = words.detail(alert);
  const actions = alertActions(alert);
  const ack = () =>
    acknowledge.mutate(
      { alertId: alert.id },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("oversight.alerts.acknowledgedToast") });
        },
        onError: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({ variant: "danger", label: t("oversight.mobile.alerts.failed") });
        },
      },
    );
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-4"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View className="gap-2">
        <AlertLevelChip level={alert.level} />
        <Text accessibilityRole="header" className="font-heading-bold text-2xl text-foreground">
          {words.title(alert)}
        </Text>
        {detail ? <Text className="font-body text-base text-muted">{detail}</Text> : null}
      </View>
      <Facts
        rows={[
          { label: t("oversight.mobile.alerts.number"), value: alert.number },
          { label: t("oversight.mobile.alerts.where"), value: words.where(alert) },
          { label: t("oversight.mobile.alerts.raised"), value: format.date(alert.since) },
          {
            label: t("oversight.mobile.alerts.assigned"),
            value: alert.assignedTo
              ? text(alert.assignedTo.name)
              : t("oversight.mobile.alerts.nobody"),
          },
          ...(alert.acknowledged
            ? [
                {
                  label: t("oversight.alerts.acknowledged"),
                  value: t("oversight.alerts.acknowledgedBy", {
                    name: text(alert.acknowledged.by.name),
                  }),
                },
              ]
            : []),
        ]}
      />
      {alert.restricted ? (
        <View className="flex-row items-center gap-2 rounded-xl bg-surface px-4 py-3">
          <ShieldCheck color={accent} size={18} />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("oversight.alerts.restricted")}
          </Text>
        </View>
      ) : null}
      {actions.acknowledge ? (
        <Button
          accessibilityState={{ busy: acknowledge.isPending }}
          isDisabled={acknowledge.isPending}
          size="lg"
          variant="primary"
          onPress={ack}
        >
          <Button.Label>{t("oversight.alerts.acknowledge")}</Button.Label>
        </Button>
      ) : null}
      {actions.dismissOnConsole ? (
        <View className="flex-row items-center gap-2 rounded-xl bg-surface px-4 py-3">
          <Monitor color={accent} size={18} />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("oversight.mobile.alerts.dismissOnConsole")}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
