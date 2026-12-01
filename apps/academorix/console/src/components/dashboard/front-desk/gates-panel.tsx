import type { CheckInGate } from "@academorix/api";
import { useCheckInGates } from "@academorix/api/react";
import { Skeleton } from "@heroui/react";

import {
  EmptyState,
  ErrorState,
  LifecycleChip,
  SummaryTable,
  type SummaryColumn,
} from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

/*
 * Gates (blueprint §13.7): the doors and readers a band, card or QR pass is tapped at. The list is
 * the server's own (active gates this person may see). Adding a gate and the tap log have no
 * read in the API client yet, so this panel only lists.
 */
export function GatesPanel({ enabled }: { enabled: boolean }) {
  const t = useT();
  const gates = useCheckInGates(enabled);
  if (gates.isPending) return <Skeleton className="h-24 w-full" />;
  if (gates.isError)
    return <ErrorState compact error={gates.error} onRetry={() => void gates.refetch()} />;
  const rows = gates.data ?? [];
  if (!rows.length)
    return (
      <EmptyState
        className="py-6"
        pictogram="report"
        title={t("console.frontDesk.gates.empty")}
        why={t("console.frontDesk.gates.emptyWhy")}
      />
    );
  const columns: SummaryColumn<CheckInGate>[] = [
    {
      id: "gate",
      header: t("console.frontDesk.gates.col.gate"),
      cell: (g) => <span className="font-medium">{g.label}</span>,
    },
    {
      id: "status",
      header: t("console.frontDesk.gates.col.status"),
      cell: () => <LifecycleChip label={t("console.frontDesk.gates.active")} status="active" />,
    },
  ];
  return (
    <SummaryTable
      caption={t("console.frontDesk.gates.title")}
      columns={columns}
      getRowId={(g) => g.id}
      rows={rows}
    />
  );
}
