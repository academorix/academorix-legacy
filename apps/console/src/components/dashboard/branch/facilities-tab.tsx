import { useT } from "@/lib/i18n";
import { useFacilities } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Link } from "react-router";
import { Skeleton } from "@heroui/react";
import { LifecycleChip } from "@/components/platform/status";
import { ErrorState } from "@/components/platform/error-state";
import { EmptyState } from "@/components/platform/empty-state";

/*
 * Facilities — list of resources with type, status, capacity; each row links to /academy/facilities.
 */

export function FacilitiesTab({ branchScopeId }: { branchScopeId: Id<"scope"> }) {
  const t = useT();
  const facilitiesQuery = useFacilities(branchScopeId);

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
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-lg" />
        ))}
      </div>
    );

  const facilities = facilitiesQuery.data.facilities;

  if (facilities.length === 0) {
    return (
      <EmptyState
        pictogram="invoice"
        title={t("console.branch.facilities.empty")}
        why={t("console.branch.facilities.emptyWhy")}
      />
    );
  }

  return (
    <div className="space-y-2">
      {facilities.map((f) => (
        <Link
          key={f.resource.id}
          className="block rounded-lg border border-separator p-3 hover:bg-surface-secondary"
          to={`/academy/facilities?facility=${f.resource.id}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{f.label}</p>
              <p className="type-small text-muted">{f.resource.name}</p>
            </div>
            <div className="flex items-center gap-2 text-end">
              {f.resource.capacity !== null ? (
                <span className="type-small type-data">{f.resource.capacity}</span>
              ) : null}
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
