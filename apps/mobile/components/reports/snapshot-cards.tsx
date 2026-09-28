import type { OwnerSnapshot } from "@academorix/api";
import { useOwnerSnapshot } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Skeleton } from "heroui-native";
import { Text, View } from "react-native";

import { Card, Section } from "@/components/ui/section";
import { DataNum, Eyebrow } from "@/components/ui/typography";

/**
 * The academy snapshot for owners and branch managers who also use the app: attendance,
 * collections, arrears and capacity. Renders only with `reports.view`; the money cards only
 * when the server returns them (`reports.finance` — owner / admin / finance). The server
 * re-checks every call; the full reports are in the console.
 */

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

function Tile({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "danger" | "warning";
}) {
  return (
    <Card className="min-w-[46%] flex-1 gap-1">
      <Eyebrow>{label}</Eyebrow>
      <DataNum className="text-2xl">{value}</DataNum>
      <Text
        className={`font-body text-xs ${tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-muted"}`}
      >
        {detail}
      </Text>
    </Card>
  );
}

export function snapshotTiles(s: OwnerSnapshot) {
  const a = s.attendance;
  const tiles: {
    key: string;
    label: string;
    value: string;
    detail: string;
    tone?: "danger" | "warning";
  }[] = [
    {
      key: "attendance",
      label: "Attendance · 30d",
      value: pct(a.rate30d),
      detail:
        (a.delta === null ? "" : `${a.delta > 0 ? "+" : ""}${a.delta} pts · `) +
        (a.atRisk ? `${a.atRisk} at drop-out risk` : "nobody at risk"),
      tone: a.atRisk ? "warning" : undefined,
    },
  ];
  if (s.collections)
    tiles.push({
      key: "collections",
      label: "Collected · month",
      value: formatMoney(s.collections.collectedThisMonth),
      detail: `of ${formatMoney(s.collections.invoicedThisMonth)} invoiced`,
    });
  if (s.arrears)
    tiles.push({
      key: "arrears",
      label: "Overdue",
      value: formatMoney(s.arrears.total),
      detail: `${s.arrears.payers} payer${s.arrears.payers === 1 ? "" : "s"} · ${formatMoney(s.arrears.over60)} over 60 days`,
      tone: s.arrears.over60.amountMinor > 0 ? "danger" : undefined,
    });
  tiles.push({
    key: "capacity",
    label: "Occupancy · 4 wks",
    value: pct(s.capacity.occupancy),
    detail: `squads ${pct(s.capacity.rosterFill)} full · ${s.capacity.fullSquads} at capacity`,
  });
  return tiles;
}

export function SnapshotCards() {
  const allowed = useCan("reports.view");
  const q = useOwnerSnapshot(allowed);
  if (!allowed || q.isError) return null;
  return (
    <Section title="Academy snapshot">
      {q.data ? (
        <View accessibilityLabel="Academy snapshot" className="flex-row flex-wrap gap-3">
          {snapshotTiles(q.data).map((t) => (
            <Tile key={t.key} detail={t.detail} label={t.label} tone={t.tone} value={t.value} />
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
        Full reports and exports are in the console.
      </Text>
    </Section>
  );
}
