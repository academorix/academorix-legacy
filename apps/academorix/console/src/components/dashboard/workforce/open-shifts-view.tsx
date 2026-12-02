import type { WorkforceOpenShift } from "@academorix/api";
import { useWorkforceOpenShifts } from "@academorix/api/react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { DayField } from "@/components/platform/day-field";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { academyToday, formatDate, formatTimeRange } from "../datetime";
import { OverlaySheet } from "../drawer";
import { PageShell } from "../layout";
import { EnumCombobox } from "../pickers";
import { isIsoDate, today, useCanManageWorkforce, useStaffNames, useVenueNames } from "./kit";
import { fillableOpenShifts, shiftDate } from "./rota-model";
import { ShiftChips, ShiftDrawer, useRoleLabel, type FindingContext } from "./rota-parts";

/*
 * Workforce → Open shifts (`/workforce/open-shifts`, ACA-2485, board DutyRota "Open shifts"): the
 * shifts nobody holds yet, from a start day (`?from=`, default today) for two weeks, at one venue or
 * all (`?venue=`). A manager opens one (`?shift=<id>`) to put a person on it; the server refuses a
 * person on leave, away, already on an overlapping shift or without a staff role here, and narrows
 * the list to the venues the manager reaches. Drafts are listed too (a manager sees the plan); the
 * people on the rota see only published ones on their phones.
 */

const DAYS = 14;
const dayOf = (iso: string) => academyToday(new Date(iso));

export function WorkforceOpenShiftsView() {
  const t = useT();
  const canManage = useCanManageWorkforce();
  const [params, setParams] = useSearchParams();
  const asked = params.get("from");
  const from = isIsoDate(asked) ? asked : today();
  const to = shiftDate(from, DAYS - 1);
  const venue = params.get("venue");
  const venues = useVenueNames();
  const names = useStaffNames();
  const roleLabel = useRoleLabel();
  const q = useWorkforceOpenShifts({ from, to, venueId: venue ?? undefined });
  // Read once per page view: the list keeps shifts that had not ended when it was read.
  const items = useMemo(() => (q.data ? fillableOpenShifts(q.data.items) : undefined), [q.data]);
  const byId = useMemo(() => new Map((items ?? []).map((s) => [s.id, s])), [items]);
  const shiftParam = params.get("shift");
  const opened = shiftParam ? byId.get(shiftParam) : undefined;
  const findingContext: FindingContext = { names, venues: venues.names, shifts: byId, dayOf };

  const setParam = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        if (value) out.set(key, value);
        else out.delete(key);
        return out;
      },
      { replace: true },
    );

  const resource = useResource({
    noun: t("console.workforce.open.noun"),
    plural: t("console.workforce.open.plural"),
    list: {
      data: items,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      refetch: q.refetch,
    },
  });

  const columns: ResourceColumn<WorkforceOpenShift>[] = [
    {
      id: "day",
      header: t("console.workforce.open.col.day"),
      value: (r) => formatDate(dayOf(r.startsAt)),
      isPrimary: true,
    },
    {
      id: "time",
      header: t("console.workforce.open.col.time"),
      value: (r) => formatTimeRange(r.startsAt, r.endsAt),
    },
    {
      id: "duty",
      header: t("console.workforce.open.col.duty"),
      value: (r) => roleLabel(r.role),
    },
    {
      id: "venue",
      header: t("console.workforce.open.col.venue"),
      value: (r) => venues.names.get(r.venueId) ?? t("console.workforce.unknownVenue"),
    },
    {
      id: "state",
      header: t("console.workforce.open.col.state"),
      value: (r) =>
        r.publishedAt ? t("console.workforce.open.published") : t("console.workforce.rota.draft"),
      cell: (r) => <ShiftChips shift={r} />,
    },
  ];

  const rowActions: RowAction<WorkforceOpenShift>[] = canManage
    ? [
        {
          id: "assign",
          label: t("console.workforce.open.assign"),
          onAction: (r) => setParam("shift", r.id),
        },
      ]
    : [];

  return (
    <PageShell
      description={t("console.workforce.open.hint")}
      title={t("console.workforce.open.title")}
      variant="list"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <DayField
              label={t("console.workforce.rota.from")}
              value={from}
              onChange={(v) => setParam("from", isIsoDate(v) && v !== today() ? v : null)}
            />
          </div>
          <div className="w-56">
            <EnumCombobox
              allLabel={t("console.workforce.allVenues")}
              isLoading={venues.isLoading}
              label={t("console.workforce.venue")}
              options={venues.options}
              value={venue}
              onChange={(v) => setParam("venue", v && v !== "all" ? v : null)}
            />
          </div>
          <p className="type-small pb-2 text-muted">
            {t("console.workforce.open.range", { from: formatDate(from), to: formatDate(to) })}
          </p>
        </div>
        <ResourceTable
          ariaLabel={t("console.workforce.open.title")}
          columns={columns}
          csvFilename="open-shifts"
          empty={{
            title: t("console.workforce.open.empty"),
            description: t("console.workforce.open.emptyHint", {
              from: formatDate(from),
              to: formatDate(to),
            }),
          }}
          getRowId={(r) => r.id}
          resource={resource}
          rowActions={rowActions}
          onView={(r) => setParam("shift", r.id)}
        />
      </div>
      <OverlaySheet
        ariaLabel={t("console.workforce.shift.title")}
        isOpen={opened !== undefined}
        size="md"
        onOpenChange={(open) => !open && setParam("shift", null)}
      >
        {opened ? (
          <ShiftDrawer
            canManage={canManage}
            findingContext={findingContext}
            findings={[]}
            names={names}
            shift={opened}
            venues={venues.names}
          />
        ) : null}
      </OverlaySheet>
    </PageShell>
  );
}
