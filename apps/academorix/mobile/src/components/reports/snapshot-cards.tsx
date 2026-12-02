import type { OwnerSnapshot } from "@academorix/api";
import { useOwnerSnapshot } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Skeleton } from "heroui-native";
import { Text, View } from "react-native";

import { Section } from "@/src/components/ui/section";
import { KpiCard } from "@/src/components/viz/kpi-card";
import { useT } from "@/src/components/i18n/i18n";
import { kpiTrend, type KpiTrend } from "@/src/functions/kpi-trend.function";
import type { T } from "@/src/types/message.type";

/**
 * The academy snapshot for owners and branch managers who also use the app: attendance,
 * collections, arrears and capacity. Renders only with `reports.view`; the money cards only
 * when the server returns them (`reports.finance` — owner / admin / finance). The server
 * re-checks every call; the full reports are in the console.
 */

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

export function snapshotTiles(s: OwnerSnapshot, t: T) {
  const a = s.attendance;
  const trend = kpiTrend(a.delta);
  const tiles: {
    key: string;
    label: string;
    value: string;
    detail: string;
    tone?: "danger" | "warning";
    trend?: { direction: KpiTrend["direction"]; text: string };
  }[] = [
    {
      key: "attendance",
      label: t("mobile.reports.snapshot.attendance"),
      value: pct(a.rate30d),
      detail: t("mobile.reports.snapshot.attendanceDetail", {
        // The change is on the TrendChip (and in its spoken label), not repeated in the detail.
        delta: "none",
        atRisk: a.atRisk,
      }),
      tone: a.atRisk ? "warning" : undefined,
      trend: trend
        ? {
            direction: trend.direction,
            text: t("mobile.reports.snapshot.deltaPts", { delta: trend.delta }),
          }
        : undefined,
    },
  ];
  if (s.collections)
    tiles.push({
      key: "collections",
      label: t("mobile.reports.snapshot.collected"),
      value: formatMoney(s.collections.collectedThisMonth),
      detail: t("mobile.reports.snapshot.collectedDetail", {
        amount: formatMoney(s.collections.invoicedThisMonth),
      }),
    });
  if (s.arrears)
    tiles.push({
      key: "arrears",
      label: t("mobile.reports.snapshot.overdue"),
      value: formatMoney(s.arrears.total),
      detail: t("mobile.reports.snapshot.overdueDetail", {
        payers: s.arrears.payers,
        amount: formatMoney(s.arrears.over60),
      }),
      tone: s.arrears.over60.amountMinor > 0 ? "danger" : undefined,
    });
  tiles.push({
    key: "capacity",
    label: t("mobile.reports.snapshot.occupancy"),
    value: pct(s.capacity.occupancy),
    detail: t("mobile.reports.snapshot.occupancyDetail", {
      fill: pct(s.capacity.rosterFill),
      full: s.capacity.fullSquads,
    }),
  });
  return tiles;
}

export function SnapshotCards() {
  const t = useT();
  const allowed = useCan("reports.view");
  const q = useOwnerSnapshot(allowed);
  if (!allowed || q.isError) return null;
  return (
    <Section title={t("mobile.reports.snapshot.title")}>
      {q.data ? (
        <View
          accessibilityLabel={t("mobile.reports.snapshot.title")}
          className="flex-row flex-wrap gap-3"
        >
          {snapshotTiles(q.data, t).map((tile) => (
            <KpiCard
              key={tile.key}
              detail={tile.detail}
              label={tile.label}
              tone={tile.tone}
              trend={tile.trend}
              value={tile.value}
            />
          ))}
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-24 min-w-[46%] flex-1 rounded-md" />
          ))}
        </View>
      )}
      <Text className="px-1 font-body text-xs text-muted">
        {t("mobile.reports.snapshot.footer")}
      </Text>
    </Section>
  );
}
