import type { LeadView } from "@academorix/api";
import { useMe, useMoveLead, useUpdateLead } from "@academorix/api/react";
import {
  LEAD_SOURCE_LABELS,
  LEAD_STAGE_LABELS,
  sport,
  type Id,
  type LeadId,
} from "@academorix/domain";
import { CircleCheck, Person } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo } from "react";

import { errorMessage, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatShortDate } from "../format";
import { plural } from "../labels";
import { notify } from "@/components/platform/notify";
import { FollowUpChip } from "./kit";

/*
 * /enrollment/leads?view=list — the same leads as the board (the page's search and filters
 * are applied before they get here) as a Pro DataGrid through the console's ResourceTable:
 * sortable columns, stacked cards below 768px, selection, CSV export of the view or the
 * selection, and the bulk actions the lead API supports — "Mark contacted" (moveLead, per
 * lead, only where the server's rules allow it) and "Assign to me" (updateLead). A row opens
 * the lead drawer, like a card on the board.
 */

const STAGE_COLOR: Record<
  LeadView["stage"],
  "default" | "accent" | "warning" | "success" | "danger"
> = {
  new: "accent",
  contacted: "default",
  trial_booked: "warning",
  trial_done: "warning",
  offer: "accent",
  won: "success",
  lost: "danger",
};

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

const COLUMNS: readonly ResourceColumn<LeadView>[] = [
  {
    id: "name",
    header: "Name",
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
    header: "Child / age group",
    sortable: true,
    minWidth: 160,
    card: "subtitle",
    value: (l) => childText(l),
  },
  {
    id: "source",
    header: "Source",
    sortable: true,
    card: "field",
    value: (l) => LEAD_SOURCE_LABELS[l.source],
  },
  {
    id: "stage",
    header: "Stage",
    sortable: true,
    card: "status",
    value: (l) => LEAD_STAGE_LABELS[l.stage],
    cell: (l) => (
      <span className="flex flex-wrap items-center gap-1">
        <Chip color={STAGE_COLOR[l.stage]} size="sm" variant="soft">
          <Chip.Label>{LEAD_STAGE_LABELS[l.stage]}</Chip.Label>
        </Chip>
        <FollowUpChip state={l.followUp} />
      </span>
    ),
  },
  {
    id: "owner",
    header: "Owner",
    sortable: true,
    card: "field",
    value: (l) => l.ownerName ?? "Unassigned",
    cell: (l) => l.ownerName ?? <span className="text-muted">Unassigned</span>,
  },
  {
    id: "lastContact",
    header: "Last contact",
    sortable: true,
    card: "field",
    value: (l) => l.lastActivityAt?.slice(0, 10) ?? null,
    cell: (l) =>
      l.lastActivityAt ? (
        formatShortDate(l.lastActivityAt.slice(0, 10))
      ) : (
        <span className="text-muted">Never</span>
      ),
  },
  {
    id: "created",
    header: "Created",
    sortable: true,
    card: "field",
    value: (l) => l.createdAt.slice(0, 10),
    cell: (l) => formatShortDate(l.createdAt.slice(0, 10)),
  },
];

export function LeadsList({
  leads,
  filtered,
  query,
  onOpen,
}: {
  /** Already filtered by the page (search, source, follow-up). */
  leads: readonly LeadView[];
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
}) {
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
        `${plural(moved, "lead")} marked contacted${skipped ? ` · ${skipped} skipped (already past it or can't move)` : ""}`,
      );
    else if (skipped) notify.danger("None of the selected leads can move to Contacted.");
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
    if (done) notify.success(`${plural(done, "lead")} assigned to you`);
    else notify.success("Those leads are already yours.");
  };

  return (
    <ResourceTable<LeadView>
      ariaLabel="Leads"
      bulkActions={[
        {
          id: "contacted",
          label: "Mark contacted",
          icon: <CircleCheck aria-hidden className="size-4" />,
          onAction: markContacted,
        },
        {
          id: "assign",
          label: "Assign to me",
          icon: <Person aria-hidden className="size-4" />,
          onAction: me.data ? assignToMe : undefined,
        },
      ]}
      columns={COLUMNS}
      csvFilename="leads"
      empty={
        filtered
          ? {
              title: "No leads match",
              description: "Try another search, or clear the filters.",
              pictogram: "report",
            }
          : { title: "No leads yet", pictogram: "report" }
      }
      getRowId={(l) => l.id}
      initialSort={{ column: "created", direction: "descending" }}
      resource={resource}
      search={false}
      selectable
      onView={onOpen}
    />
  );
}
