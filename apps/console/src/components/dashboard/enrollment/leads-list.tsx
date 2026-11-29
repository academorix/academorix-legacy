import { notify } from "@/components/platform/notify";
import { ResourceKpis } from "@/components/platform";
import type { LeadView } from "@academorix/api";
import { useMe, useMoveLead, useUpdateLead } from "@academorix/api/react";
import { sport, type Id, type LeadId } from "@academorix/domain";
import { CircleCheck, Person } from "@gravity-ui/icons";
import { useMemo } from "react";

import { useActionRunner, type ActionDef } from "@/components/platform/actions";

import { useI18n } from "@/components/i18n/i18n";

import { errorMessage, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatShortDate } from "../format";
import { FollowUpChip, LeadStageChip, useEnrollmentLabels } from "./kit";

/*
 * /enrollment/leads?view=list — the same leads as the board (the page's search and filters
 * are applied before they get here) as a Pro DataGrid through the console's ResourceTable:
 * sortable columns, stacked cards below 768px, selection, CSV export of the view or the
 * selection, and the bulk actions the lead API supports — "Mark contacted" (moveLead, per
 * lead, only where the server's rules allow it) and "Assign to me" (updateLead). A row opens
 * the lead drawer, like a card on the board.
 */

const childAge = (dob: string | null) => {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  if (
    now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())
  )
    a -= 1;
  return a;
};

const childText = (l: LeadView) => {
  if (!l.child) return l.sportKey ? sport(l.sportKey).name : null;
  const a = childAge(l.child.dateOfBirth);
  return `${l.child.firstName}${a !== null ? `, ${a}` : ""}${l.sportKey ? ` · ${sport(l.sportKey).name}` : ""}`;
};

function useColumns(): readonly ResourceColumn<LeadView>[] {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  return useMemo(
    () => [
      {
        id: "name",
        header: t("console.enrollment.list.name"),
        isPrimary: true,
        sortable: true,
        minWidth: 180,
        value: (l) => `${l.contact.firstName} ${l.contact.lastName}`,
        cell: (l) => (
          <span className="flex flex-col">
            <span className="font-medium">
              {l.contact.firstName} {l.contact.lastName}
            </span>
            {l.contact.email || l.contact.phone ? (
              <span className="type-small text-muted">{l.contact.email ?? l.contact.phone}</span>
            ) : null}
          </span>
        ),
      },
      {
        id: "child",
        header: t("console.enrollment.list.child"),
        sortable: true,
        minWidth: 160,
        card: "subtitle",
        value: (l) => childText(l),
      },
      {
        id: "source",
        header: t("console.enrollment.list.source"),
        sortable: true,
        card: "field",
        value: (l) => labels.leadSource(l.source),
      },
      {
        id: "stage",
        header: t("console.enrollment.list.stage"),
        sortable: true,
        card: "status",
        value: (l) => labels.leadStage(l.stage),
        cell: (l) => (
          <span className="flex flex-wrap items-center gap-1">
            <LeadStageChip stage={l.stage} />
            <FollowUpChip state={l.followUp} />
          </span>
        ),
      },
      {
        id: "owner",
        header: t("console.enrollment.list.owner"),
        sortable: true,
        card: "field",
        value: (l) => l.ownerName ?? t("console.enrollment.list.unassigned"),
        cell: (l) =>
          l.ownerName ?? (
            <span className="text-muted">{t("console.enrollment.list.unassigned")}</span>
          ),
      },
      {
        id: "lastContact",
        header: t("console.enrollment.list.lastContact"),
        sortable: true,
        card: "field",
        value: (l) => l.lastActivityAt?.slice(0, 10) ?? null,
        cell: (l) =>
          l.lastActivityAt ? (
            formatShortDate(l.lastActivityAt.slice(0, 10))
          ) : (
            <span className="text-muted">{t("console.enrollment.list.never")}</span>
          ),
      },
      {
        id: "created",
        header: t("console.enrollment.list.created"),
        sortable: true,
        card: "field",
        value: (l) => l.createdAt.slice(0, 10),
        cell: (l) => formatShortDate(l.createdAt.slice(0, 10)),
      },
    ],
    [t, labels],
  );
}

export function LeadsList({
  leads,
  allLeads,
  filtered,
  query,
  onOpen,
  onLose,
}: {
  /** Already filtered by the page (search, source, follow-up). */
  leads: readonly LeadView[];
  /** Every lead, unfiltered: the KPI figures do not move with the filters. */
  allLeads: readonly LeadView[];
  /** A search or filter is narrowing the leads (the empty state says "no match", not "none"). */
  filtered: boolean;
  query: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    isFetching: boolean;
    refetch: () => unknown;
  };
  onOpen: (lead: LeadView) => void;
  /** Opens the page's "why lost" dialog for one lead. */
  onLose?: (lead: LeadView) => void;
}) {
  const { t } = useI18n();
  const columns = useColumns();
  const me = useMe();
  const move = useMoveLead();
  const update = useUpdateLead();
  const { isPending, isError, error, isFetching, refetch } = query;
  const list = useMemo(
    () => ({ data: isPending ? undefined : leads, isPending, isError, error, isFetching, refetch }),
    [leads, isPending, isError, error, isFetching, refetch],
  );
  const resource = useResource<LeadView>({
    noun: "lead",
    plural: "leads",
    module: "M4",
    list,
  });

  const markContacted = async (rows: readonly LeadView[]) => {
    const ok = rows.filter((l) => l.can.edit && l.moves.includes("contacted"));
    let moved = 0;
    for (const l of ok) {
      try {
        await move.mutateAsync({ leadId: l.id as LeadId, to: "contacted" });
        moved++;
      } catch (e) {
        notify.danger(`${l.contact.firstName}: ${errorMessage(e)}`);
      }
    }
    const skipped = rows.length - ok.length;
    if (moved)
      notify.success(
        skipped
          ? t("console.enrollment.list.markedContactedSkipped", { count: moved, skipped })
          : t("console.enrollment.list.markedContacted", { count: moved }),
      );
    else if (skipped) notify.danger(t("console.enrollment.list.noneCanMove"));
  };

  const assignToMe = async (rows: readonly LeadView[]) => {
    const userId = me.data?.user.id;
    if (!userId) return;
    const ok = rows.filter((l) => l.can.edit && l.ownerUserId !== userId);
    let done = 0;
    for (const l of ok) {
      try {
        await update.mutateAsync({
          leadId: l.id as LeadId,
          patch: { ownerUserId: userId as Id<"user"> },
        });
        done++;
      } catch (e) {
        notify.danger(`${l.contact.firstName}: ${errorMessage(e)}`);
      }
    }
    if (done) notify.success(t("console.enrollment.list.assigned", { count: done }));
    else notify.success(t("console.enrollment.list.alreadyYours"));
  };

  /*
   * The action system (R1-11). These change the lead's record only and never reach a family, so
   * they run at once (reversible). The server's `can.edit` and `moves` decide per lead; marking a
   * lead lost asks why in its own dialog (the page owns it).
   */
  const runner = useActionRunner();
  const canContact = (l: LeadView) => l.can.edit && l.moves.includes("contacted");
  const actionDefs: ActionDef<LeadView>[] = [
    {
      id: "contacted",
      label: t("console.enrollment.list.markContacted"),
      icon: <CircleCheck aria-hidden className="size-4" />,
      needs: "many",
      cost: "reversible",
      appliesTo: canContact,
      run: (rows) => markContacted(rows),
    },
    ...(me.data
      ? [
          {
            id: "assign",
            label: t("console.enrollment.list.assignToMe"),
            icon: <Person aria-hidden className="size-4" />,
            needs: "many",
            cost: "reversible",
            appliesTo: (l: LeadView) => l.can.edit && l.ownerUserId !== me.data?.user.id,
            run: (rows: readonly LeadView[]) => assignToMe(rows),
          } satisfies ActionDef<LeadView>,
        ]
      : []),
    ...(onLose
      ? [
          {
            id: "lose",
            label: t("console.enrollment.list.markLost"),
            needs: "one",
            cost: "reversible",
            collects: true,
            tone: "danger",
            appliesTo: (l: LeadView) =>
              l.can.edit && l.moves.includes("lost") && l.stage !== "won" && l.stage !== "lost",
            run: ([l]: readonly LeadView[]) => onLose(l!),
          } satisfies ActionDef<LeadView>,
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <ResourceKpis
        label={t("console.kpi.leads.label")}
        rows={isPending ? null : allLeads}
        items={[
          {
            id: "open",
            label: t("console.kpi.leads.open"),
            value: (r) => r.filter((l) => l.stage !== "won" && l.stage !== "lost").length,
          },
          {
            id: "trials",
            label: t("console.kpi.leads.trials"),
            value: (r) => r.filter((l) => l.stage === "trial_booked").length,
          },
          {
            id: "overdue",
            label: t("console.kpi.leads.overdue"),
            warn: "danger",
            value: (r) => r.filter((l) => l.followUp === "overdue").length,
          },
          {
            id: "won",
            label: t("console.kpi.leads.won"),
            value: (r) => r.filter((l) => l.stage === "won").length,
          },
        ]}
      />
      <ResourceTable<LeadView>
        ariaLabel={t("console.enrollment.list.leads")}
        actions={{ defs: actionDefs, runner }}
        columns={columns}
        csvFilename="leads"
        empty={
          filtered
            ? {
                title: t("console.enrollment.list.noMatch"),
                description: t("console.enrollment.list.noMatchHint"),
                pictogram: "report",
              }
            : { title: t("console.enrollment.list.empty"), pictogram: "report" }
        }
        getRowId={(l) => l.id}
        initialSort={{ column: "created", direction: "descending" }}
        resource={resource}
        search={false}
        selectable
        onView={onOpen}
      />
    </div>
  );
}
