import { useT } from "@/components/i18n/i18n";
import { useFacilities } from "@academorix/api/react";
import type { Id, FacilityBlock } from "@academorix/domain";
import type { FacilityView } from "@academorix/api";
import { Skeleton } from "@heroui/react";
import { BlockPill } from "@/components/dashboard/facilities/kit";
import { ErrorState } from "@/components/platform/error-state";
import { EmptyState } from "@/components/platform/empty-state";

/*
 * Maintenance — blocks of kind "maintenance" with date range.
 */

export function MaintenanceTab({ branchScopeId }: { branchScopeId: Id<"scope"> }) {
  const t = useT();
  const facilitiesQuery = useFacilities(branchScopeId);

  // Collect all maintenance blocks
  const maintenanceBlocks: Array<
    FacilityBlock & { facilityName: string; facilityId: Id<"resource"> }
  > =
    facilitiesQuery.data?.facilities.flatMap((f: FacilityView) => {
      const blocks = f.blocks?.filter((block: FacilityBlock) => block.kind === "maintenance") ?? [];
      return blocks.map((block: FacilityBlock) => ({
        ...block,
        facilityName: f.label,
        facilityId: f.resource.id,
      }));
    }) ?? [];

  if (facilitiesQuery.isError)
    return (
      <ErrorState
        compact
        error={facilitiesQuery.error}
        onRetry={() => void facilitiesQuery.refetch()}
      />
    );

  if (facilitiesQuery.isPending)
    return (
      <div className="space-y-3">
        {Array.from({ length: 2 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );

  if (maintenanceBlocks.length === 0) {
    return (
      <EmptyState
        pictogram="invoice"
        title={t("console.branch.maintenance.empty")}
        why={t("console.branch.maintenance.emptyWhy")}
      />
    );
  }

  // Sort by 'start' date, newest first
  const sorted = [...maintenanceBlocks].sort((a, b) => b.start.localeCompare(a.start));

  return (
    <div className="space-y-2">
      {sorted.map((block) => (
        <div
          key={`${block.facilityId}-${block.start}`}
          className="rounded-surface border border-separator p-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{block.facilityName}</p>
              <p className="type-small text-muted">
                {block.start}
                {block.end ? ` – ${block.end}` : ""}
              </p>
            </div>
            <BlockPill kind="maintenance" />
          </div>
          {block.reason ? <p className="type-small mt-2 text-muted">{block.reason}</p> : null}
        </div>
      ))}
    </div>
  );
}
