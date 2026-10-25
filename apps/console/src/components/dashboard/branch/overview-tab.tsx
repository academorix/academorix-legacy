import { useT, words } from "@/lib/i18n";
import type { BranchRecord } from "@/components/dashboard/refine";
import { formatBps, formatDate } from "@/components/dashboard/format";
import { LazyVenueMap, type VenuePin } from "@/components/dashboard/map";
import { useBranchStaff, useFacilities, useSaveBranchNotes } from "@academorix/api/react";
import type { FacilityView } from "@academorix/api";
import { Skeleton, TextArea, Button, TextField, Card, Popover } from "@heroui/react";
import { useNavigate } from "react-router";
import { SportTag } from "@/components/dashboard/programme";
import { useAllowed } from "@/components/dashboard/athletes/use-allowed";
import { useState } from "react";
import { notify } from "@/components/platform/notify";

const bps = formatBps;

// WeeklyHours is indexed by DayOfWeek: 0 = Sunday … 6 = Saturday.
const DAY_KEY = [
  "console.branch.hours.day.sunday",
  "console.branch.hours.day.monday",
  "console.branch.hours.day.tuesday",
  "console.branch.hours.day.wednesday",
  "console.branch.hours.day.thursday",
  "console.branch.hours.day.friday",
  "console.branch.hours.day.saturday",
] as const;

/*
 * Overview — branch details, capacity, KPIs, opening hours from root venue.
 */

export function OverviewTab({ branch }: { branch: BranchRecord }) {
  const t = useT();
  const b = branch.branch;
  const r = branch.region;
  const terminology = words(branch.structure.terminology);

  // Facilities for opening hours and KPI counts
  const facilitiesQuery = useFacilities(b.scopeId);

  // Staff notes
  const staffQuery = useBranchStaff(b.scopeId);
  const canEdit = useAllowed("branches", "edit"); // presentation only; the server re-checks
  const saveNotes = useSaveBranchNotes();
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [editingNotes, setEditingNotes] = useState(false);
  const navigate = useNavigate();

  const notes = notesDraft ?? staffQuery.data?.notes ?? "";
  const hasUnsavedChanges = notesDraft !== null && notesDraft !== (staffQuery.data?.notes ?? "");

  const handleSaveNotes = async () => {
    if (notesDraft === null) return; // an empty draft clears the notes
    try {
      await saveNotes.mutateAsync({ branchScopeId: b.scopeId, notes: notesDraft });
      setNotesDraft(null);
      setEditingNotes(false);
      notify.success(t("console.branch.notes.saved"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === "aborted") {
        window.location.reload();
      } else {
        notify.apiError(error);
      }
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

  const SPORTS_SHOWN = 6;
  const extra = b.sports.slice(SPORTS_SHOWN);
  const edited =
    staffQuery.data?.notesEditedBy && staffQuery.data?.notesEditedAt
      ? t("console.branch.notes.lastEdited", {
          name: staffQuery.data.notesEditedBy,
          time: formatDate(staffQuery.data.notesEditedAt),
        })
      : null;
  const cap = b.capacity;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <Card.Header>
            <Card.Title>{t("console.branch.details.title")}</Card.Title>
          </Card.Header>
          <Card.Content className="space-y-4">
            <div className="space-y-1">
              <p className="type-small text-muted">{t("console.settings.general.address")}</p>
              {b.address ? (
                <p>{b.address}</p>
              ) : canEdit ? (
                <Button size="sm" variant="secondary" onPress={() => void navigate("edit")}>
                  {t("console.branch.address.add")}
                </Button>
              ) : (
                <p className="text-muted">{t("console.branch.address.none")}</p>
              )}
              <p className="text-muted">{b.city}</p>
            </div>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="type-small text-muted">
                  {t("console.care.safety.settings.region")}
                </dt>
                <dd>{r.name}</dd>
              </div>
              <div>
                <dt className="type-small text-muted">
                  {t("console.commerce.discounts.field.currency")}
                </dt>
                <dd className="type-data">{r.currency}</dd>
              </div>
              <div>
                <dt className="type-small text-muted">
                  {t("console.commerce.orderCreate.quote.vat")}
                </dt>
                <dd className="type-data">{bps(r.taxBps)}</dd>
              </div>
              <div>
                <dt className="type-small text-muted">{t("console.structure.locale")}</dt>
                <dd>{`${r.locale} · ${r.timezone}`}</dd>
              </div>
            </dl>
            {cap !== null && cap > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-small text-muted">
                    {t("console.rest.facilities.col.capacity")}
                  </span>
                  <span className="type-data">
                    {t("console.branch.capacity.value", {
                      count: cap,
                      athletes: terminology.athletes.toLowerCase(),
                    })}
                  </span>
                </div>
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-secondary">
                  <div
                    aria-label={t("console.branch.capacity.progress", {
                      current: branch.athleteCount,
                      max: cap,
                    })}
                    aria-valuemax={cap}
                    aria-valuemin={0}
                    aria-valuenow={branch.athleteCount}
                    className="h-full bg-accent"
                    role="progressbar"
                    style={{ width: `${Math.min(100, (branch.athleteCount / cap) * 100)}%` }}
                  />
                </div>
                <p className="type-small text-muted">
                  {t("console.branch.capacity.progress", {
                    current: branch.athleteCount,
                    max: cap,
                  })}
                </p>
              </div>
            ) : null}
          </Card.Content>
        </Card>

        {pin ? (
          <div className="aspect-video overflow-hidden rounded-lg border border-separator">
            <LazyVenueMap
              pins={[pin]}
              selectedId={b.scopeId}
              ariaLabel={t("console.branch.map.location")}
            />
          </div>
        ) : null}

        {rootVenue?.hours ? (
          <Card>
            <Card.Header>
              <Card.Title>{t("console.branch.hours.title")}</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-1">
              {rootVenue.hours.map(
                (intervals: readonly { open: string; close: string }[], dayIndex: number) => (
                  <div key={dayIndex} className="flex justify-between">
                    <span className="text-muted">{t(DAY_KEY[dayIndex]!)}</span>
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
                ),
              )}
            </Card.Content>
          </Card>
        ) : null}
      </div>

      <div className="space-y-4">
        <Card>
          <Card.Header>
            <Card.Title>{t("console.branch.sports.title")}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-wrap items-center gap-2">
            {b.sports.length === 0 ? (
              <p className="text-muted">{t("console.branch.sports.none")}</p>
            ) : null}
            {b.sports.slice(0, SPORTS_SHOWN).map((s) => (
              <SportTag key={s} sportKey={s} />
            ))}
            {extra.length > 0 ? (
              <Popover>
                <Button size="sm" variant="ghost">
                  {t("console.branch.sports.more", { count: extra.length })}
                </Button>
                <Popover.Content className="max-w-xs">
                  <Popover.Dialog className="flex flex-wrap gap-2 p-3">
                    {extra.map((s) => (
                      <SportTag key={s} sportKey={s} />
                    ))}
                  </Popover.Dialog>
                </Popover.Content>
              </Popover>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Header className="flex items-center justify-between gap-2">
            <Card.Title>{t("console.branch.notes.title")}</Card.Title>
            {canEdit && staffQuery.data && !editingNotes && notes ? (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  setNotesDraft(notes);
                  setEditingNotes(true);
                }}
              >
                {t("console.branch.notes.edit")}
              </Button>
            ) : null}
          </Card.Header>
          <Card.Content className="space-y-3">
            {!staffQuery.data ? (
              <Skeleton className="h-20 w-full rounded-lg" />
            ) : editingNotes ? (
              <>
                <TextField
                  aria-label={t("console.branch.notes.field")}
                  className="w-full"
                  value={notes}
                  onChange={setNotesDraft}
                >
                  <TextArea placeholder={t("console.branch.notes.placeholder")} rows={5} />
                </TextField>
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setNotesDraft(null);
                      setEditingNotes(false);
                    }}
                  >
                    {t("console.branch.notes.cancel")}
                  </Button>
                  <Button
                    isDisabled={!hasUnsavedChanges}
                    isPending={saveNotes.isPending}
                    size="sm"
                    variant="primary"
                    onPress={handleSaveNotes}
                  >
                    {t("console.branch.notes.save")}
                  </Button>
                </div>
              </>
            ) : notes ? (
              <p className="whitespace-pre-wrap">{notes}</p>
            ) : canEdit ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  setNotesDraft("");
                  setEditingNotes(true);
                }}
              >
                {t("console.branch.notes.add")}
              </Button>
            ) : (
              <p className="text-muted">{t("console.branch.notes.none")}</p>
            )}
            {edited && !editingNotes ? <p className="type-small text-muted">{edited}</p> : null}
          </Card.Content>
        </Card>
      </div>
    </div>
  );
}
