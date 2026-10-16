import { useT } from "@/lib/i18n";
import type { BranchRecord } from "@/components/dashboard/refine";
import { formatBps, formatDate } from "@/components/dashboard/format";
import { KpiStrip, MetricKpi } from "@/components/dashboard/analytics";
import { LazyVenueMap, type VenuePin } from "@/components/dashboard/map";
import { useBranchStaff, useSaveBranchNotes } from "@academorix/api/react";
import type { FacilityView } from "@academorix/api";
import type { DayOfWeek, FacilityBlock } from "@academorix/domain";
import { Skeleton, TextArea, Button, TextField, Label } from "@heroui/react";
import { useFacilities } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { useState } from "react";
import { notify } from "@/components/platform/notify";

const bps = formatBps;

/** `WeeklyHours` is indexed 0 = Sunday … 6 = Saturday. */
const HOUR_DAY_KEYS = {
  0: "console.branch.hours.day.sunday",
  1: "console.branch.hours.day.monday",
  2: "console.branch.hours.day.tuesday",
  3: "console.branch.hours.day.wednesday",
  4: "console.branch.hours.day.thursday",
  5: "console.branch.hours.day.friday",
  6: "console.branch.hours.day.saturday",
} as const satisfies Record<DayOfWeek, string>;

/*
 * Overview — branch details, capacity, KPIs, opening hours from root venue.
 */

export function OverviewTab({ branch }: { branch: BranchRecord }) {
  const t = useT();
  const b = branch.branch;
  const r = branch.region;
  const terminology = branch.structure.terminology;

  // Facilities for opening hours and KPI counts
  const facilitiesQuery = useFacilities(b.scopeId);

  // Staff notes
  const staffQuery = useBranchStaff(b.scopeId);
  const canEdit = useCan("structure.edit", null);
  const saveNotes = useSaveBranchNotes();
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const notes = notesDraft ?? staffQuery.data?.notes ?? "";
  const hasUnsavedChanges = notesDraft !== null && notesDraft !== (staffQuery.data?.notes ?? "");

  const handleSaveNotes = async () => {
    if (!notesDraft) return;
    setIsSaving(true);
    try {
      await saveNotes.mutateAsync({ branchScopeId: b.scopeId, notes: notesDraft });
      setNotesDraft(null);
      notify.success(t("console.branch.notes.saved"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === "aborted") {
        window.location.reload();
      } else {
        notify.apiError(error);
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Root venue (no hoursFrom/parent)
  const rootVenue = facilitiesQuery.data?.facilities.find(
    (f: FacilityView) => f.resource.kind === "venue" && !f.hoursFrom,
  );

  const pin: VenuePin | null = b.location
    ? {
        id: b.scopeId,
        name: b.name,
        location: b.location,
        kind: "branch",
        detail: b.city,
      }
    : null;

  const maintenanceBlocks =
    facilitiesQuery.data?.facilities.flatMap(
      (f: FacilityView) =>
        f.blocks?.filter((block: FacilityBlock) => block.kind === "maintenance") ?? [],
    ) ?? [];
  const openMaintenance = maintenanceBlocks.filter(
    (block: FacilityBlock) => !block.end || new Date(block.end) > new Date(),
  ).length;

  return (
    <div className="space-y-6">
      {pin ? (
        <div className="aspect-video overflow-hidden rounded-lg border border-separator">
          <LazyVenueMap
            pins={[pin]}
            selectedId={b.scopeId}
            ariaLabel={t("console.branch.map.location")}
          />
        </div>
      ) : null}

      {/* Address and region facts */}
      <section className="space-y-3">
        <h3 className="font-semibold">{t("console.settings.general.address")}</h3>
        <div className="space-y-1">
          <p>{b.address || "—"}</p>
          <p className="text-muted">{b.city}</p>
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <dt className="type-small text-muted">{t("console.care.safety.settings.region")}</dt>
            <dd>{r.name}</dd>
          </div>
          <div>
            <dt className="type-small text-muted">
              {t("console.commerce.discounts.field.currency")}
            </dt>
            <dd className="type-data">{r.currency}</dd>
          </div>
          <div>
            <dt className="type-small text-muted">{t("console.commerce.orderCreate.quote.vat")}</dt>
            <dd className="type-data">{bps(r.taxBps)}</dd>
          </div>
          <div>
            <dt className="type-small text-muted">{t("console.structure.locale")}</dt>
            <dd>{`${r.locale} · ${r.timezone}`}</dd>
          </div>
        </dl>
      </section>

      {/* Capacity */}
      <section className="space-y-3">
        <h3 className="font-semibold">{t("console.rest.facilities.col.capacity")}</h3>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="type-small">
              {t("console.branch.capacity.label", {
                athletes: terminology.athletes.toLowerCase(),
              })}
            </span>
            <span className="type-data">
              {branch.athleteCount}
              {b.capacity !== null ? ` / ${b.capacity}` : ""}
            </span>
          </div>
          {b.capacity !== null && b.capacity > 0 ? (
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-secondary">
              <div
                aria-label={t("console.branch.capacity.progress", {
                  current: branch.athleteCount,
                  max: b.capacity,
                })}
                aria-valuemax={b.capacity}
                aria-valuemin={0}
                aria-valuenow={branch.athleteCount}
                className="h-full bg-accent"
                role="progressbar"
                style={{
                  width: `${Math.min(100, (branch.athleteCount / b.capacity) * 100)}%`,
                }}
              />
            </div>
          ) : null}
        </div>
      </section>

      {/* Notes */}
      <section className="space-y-3">
        <h3 className="font-semibold">{t("console.branch.notes.title")}</h3>
        <div className="space-y-2">
          {staffQuery.data ? (
            <>
              <TextField
                aria-label={t("console.branch.notes.field")}
                className="w-full"
                value={notes}
                onChange={canEdit ? setNotesDraft : undefined}
              >
                <TextArea
                  disabled={!canEdit}
                  placeholder={t("console.branch.notes.placeholder")}
                  rows={4}
                />
              </TextField>
              {canEdit ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="text-small text-muted">
                    {staffQuery.data.notesEditedBy && staffQuery.data.notesEditedAt
                      ? t("console.branch.notes.lastEdited", {
                          name: staffQuery.data.notesEditedBy,
                          time: formatDate(staffQuery.data.notesEditedAt),
                        })
                      : null}
                  </div>
                  <Button
                    isDisabled={!hasUnsavedChanges}
                    isPending={isSaving}
                    size="sm"
                    variant="primary"
                    onPress={handleSaveNotes}
                  >
                    {t("console.branch.notes.save")}
                  </Button>
                </div>
              ) : staffQuery.data.notesEditedBy && staffQuery.data.notesEditedAt ? (
                <p className="text-small text-muted">
                  {t("console.branch.notes.lastEdited", {
                    name: staffQuery.data.notesEditedBy,
                    time: formatDate(staffQuery.data.notesEditedAt),
                  })}
                </p>
              ) : null}
            </>
          ) : (
            <Skeleton className="h-20 w-full rounded-lg" />
          )}
        </div>
      </section>

      {/* KPI strip */}
      <section>
        {facilitiesQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-24 w-full rounded-lg" />
          </div>
        ) : (
          <KpiStrip label={t("console.branch.kpis.label")}>
            <MetricKpi label={terminology.teams} value={branch.teamCount} />
            <MetricKpi label={terminology.athletes} value={branch.athleteCount} />
            <MetricKpi
              label={t("console.branch.kpis.facilities")}
              value={facilitiesQuery.data?.facilities.length ?? 0}
            />
            <MetricKpi
              label={t("console.branch.kpis.maintenance")}
              value={openMaintenance}
              tone={openMaintenance > 0 ? "warning" : undefined}
            />
          </KpiStrip>
        )}
      </section>

      {/* Opening hours (root venue) */}
      {rootVenue?.hours ? (
        <section className="space-y-3">
          <h3 className="font-semibold">{t("console.branch.hours.title")}</h3>
          <div className="space-y-1">
            {rootVenue.hours.map(
              (intervals: readonly { open: string; close: string }[], dayIndex: number) => {
                return (
                  <div key={dayIndex} className="flex justify-between">
                    <span className="text-muted">
                      {t(HOUR_DAY_KEYS[dayIndex as DayOfWeek]!)}
                    </span>
                    <span>
                      {intervals.length === 0 ? (
                        <span className="text-muted">{t("console.branch.hours.closed")}</span>
                      ) : (
                        intervals.map((interval, i) => (
                          <span key={i}>
                            {i > 0 && ", "}
                            {interval.open} – {interval.close}
                          </span>
                        ))
                      )}
                    </span>
                  </div>
                );
              },
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
