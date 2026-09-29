import type { IncidentView } from "@academorix/api";
import { useAdminIncidents, useAdvanceRtp, useRecordRtpClearance } from "@academorix/api/react";
import { INCIDENT_KIND_LABELS, RTP_STAGES } from "@academorix/domain";
import { ArrowRight, CircleCheck, Clock, FileCheck } from "@gravity-ui/icons";
import { Button, Card, toast } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import { moduleOn } from "@/lib/config";

import {
  ResourcePageHeader,
  ResourceTable,
  errorMessage,
  useResource,
  type ResourceColumn,
} from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ErrorNote, RowsSkeleton } from "../ui";
import { INCIDENT_STATUS_LABEL, IncidentStatusChip, ToneChip, formatWhen } from "./kit";

/*
 * Incident reports (academy-wide) with the guardian sign-off and the concussion
 * return-to-play plan:
 *   /health/incidents                           list
 *   /health/incidents/:incidentId               detail drawer (sign-off, RTP stepper, advance)
 *   /health/incidents/:incidentId/clearance     record written medical clearance (drawer flow)
 */

function rtpSummary(i: IncidentView): string {
  if (!i.rtp) return "";
  if (i.rtp.status.cleared) return "Cleared to play";
  const stage = RTP_STAGES[i.rtp.status.index]!;
  return `${stage.label} (${i.rtp.status.index + 1}/${RTP_STAGES.length})`;
}

function RtpCell({ i }: { i: IncidentView }) {
  if (!i.rtp) return <span className="text-muted">—</span>;
  if (i.rtp.status.cleared)
    return <ToneChip icon={CircleCheck} label="Cleared to play" tone="success" />;
  const needsClearance =
    RTP_STAGES[i.rtp.status.index]!.stage === "full_contact" && !i.rtp.medicalClearance;
  return (
    <span className="flex flex-col gap-1">
      <span className="text-sm">{rtpSummary(i)}</span>
      {needsClearance ? (
        <ToneChip icon={FileCheck} label="Awaiting medical clearance" tone="warning" />
      ) : null}
    </span>
  );
}

const COLUMNS: readonly ResourceColumn<IncidentView>[] = [
  {
    id: "athlete",
    header: "Athlete",
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (i) => i.athleteName,
    cell: (i) => (
      <span className="min-w-0">
        <span className="block font-semibold">{i.athleteName}</span>
        <span className="type-small block text-muted">{i.eventTitle ?? i.location}</span>
      </span>
    ),
  },
  {
    id: "kind",
    header: "Type",
    card: "subtitle",
    value: (i) => INCIDENT_KIND_LABELS[i.kind],
    cell: (i) => (
      <span>
        {INCIDENT_KIND_LABELS[i.kind]}
        {i.suspectedConcussion ? (
          <span className="type-small block text-danger">Suspected concussion</span>
        ) : null}
      </span>
    ),
  },
  {
    id: "occurred",
    header: "Occurred",
    sortable: true,
    value: (i) => i.occurredAt,
    cell: (i) => <span className="text-sm">{formatWhen(i.occurredAt)}</span>,
  },
  {
    id: "reporter",
    header: "Reported by",
    card: "field",
    value: (i) => i.reportedByName,
  },
  {
    id: "signoff",
    header: "Guardian sign-off",
    card: "status",
    value: (i) => INCIDENT_STATUS_LABEL[i.status],
    cell: (i) => <IncidentStatusChip status={i.status} />,
  },
  {
    id: "rtp",
    header: "Return to play",
    card: "field",
    value: rtpSummary,
    cell: (i) => <RtpCell i={i} />,
  },
];

export function IncidentsView() {
  const navigate = useNavigate();
  const list = useAdminIncidents();
  const incidents = useResource<IncidentView>({
    noun: "incident",
    plural: "incidents",
    module: "M11",
    list,
  });
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={incidents.rows?.length}
        description="Injury and incident reports, the guardian's sign-off, and concussion return-to-play plans. Coaches file reports from the coach app."
        module="M11"
        status="live"
        title="Incidents & injuries"
      />
      <ResourceTable
        ariaLabel="Incident reports"
        columns={COLUMNS}
        csvFilename="incidents"
        empty={{ title: "No incidents reported" }}
        filters={[
          {
            id: "kind",
            label: "Type",
            allLabel: "All types",
            options: Object.entries(INCIDENT_KIND_LABELS).map(([id, label]) => ({ id, label })),
            match: (i, v) => i.kind === v,
          },
          {
            id: "status",
            label: "Sign-off",
            allLabel: "Any sign-off",
            options: Object.entries(INCIDENT_STATUS_LABEL).map(([id, label]) => ({ id, label })),
            match: (i, v) => i.status === v,
          },
          {
            id: "rtp",
            label: "Return to play",
            allLabel: "All incidents",
            options: [
              { id: "active", label: "Plan in progress" },
              { id: "clearance", label: "Awaiting clearance" },
            ],
            match: (i, v) =>
              v === "active"
                ? Boolean(i.rtp && !i.rtp.status.cleared)
                : Boolean(
                    i.rtp &&
                    RTP_STAGES[i.rtp.status.index]!.stage === "full_contact" &&
                    !i.rtp.medicalClearance,
                  ),
          },
        ]}
        getRowId={(i) => i.id}
        initialSort={{ column: "occurred", direction: "descending" }}
        resource={incidents}
        searchPlaceholder="Athlete, session or reporter"
        onView={(i) => void navigate(i.id)}
      />
    </div>
  );
}

// --- detail -----------------------------------------------------------------------------

function useIncidentFromList(id: string | undefined) {
  const list = useAdminIncidents();
  return { list, incident: list.data?.find((i) => i.id === id) ?? null };
}

export function IncidentDetailRoute() {
  const { incidentId } = useParams();
  return (
    <RouteDrawer ariaLabel="Incident" size="lg">
      <IncidentDetail id={incidentId} />
      {/* clearance renders here, nested over the detail. */}
      <Outlet />
    </RouteDrawer>
  );
}

function IncidentDetail({ id }: { id: string | undefined }) {
  const navigate = useNavigate();
  const { list, incident: i } = useIncidentFromList(id);
  const advance = useAdvanceRtp();

  if (list.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Incident">
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      </ResourceDrawer>
    );
  if (list.isPending)
    return (
      <ResourceDrawer cancelLabel="Close" title="Incident">
        <RowsSkeleton label="Loading incident" rows={6} />
      </ResourceDrawer>
    );
  if (!i)
    return (
      <ResourceDrawer cancelLabel="Close" title="Incident">
        <p className="type-small text-muted">This incident wasn't found.</p>
      </ResourceDrawer>
    );

  const rtp = i.rtp;
  const needsClearance = Boolean(rtp && !rtp.medicalClearance && !rtp.status.cleared);

  const doAdvance = async () => {
    try {
      const r = await advance.mutateAsync({ incidentId: i.id });
      toast.success(
        r.rtp?.status.cleared
          ? `${i.athleteName} is cleared to play`
          : `Moved to ${RTP_STAGES[r.rtp?.status.index ?? 0]!.label}`,
      );
    } catch (e) {
      toast.danger("Couldn't advance the plan", { description: errorMessage(e) });
    }
  };

  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={
        <>
          <IncidentStatusChip status={i.status} />
          {i.suspectedConcussion ? (
            <ToneChip icon={Clock} label="Suspected concussion" tone="danger" />
          ) : null}
        </>
      }
      primary={
        rtp && !rtp.status.cleared
          ? {
              label: "Advance stage",
              icon: <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />,
              onPress: () => void doAdvance(),
              isPending: advance.isPending,
              isDisabled: !rtp.status.canAdvance,
            }
          : undefined
      }
      secondary={
        needsClearance && moduleOn("medicalRecords")
          ? [
              {
                label: "Record medical clearance",
                icon: <FileCheck aria-hidden className="size-4" />,
                onPress: () => void navigate("clearance"),
              },
            ]
          : undefined
      }
      subtitle={`${INCIDENT_KIND_LABELS[i.kind]} · ${formatWhen(i.occurredAt)}`}
      title={i.athleteName}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            {
              label: "Where",
              value: i.eventTitle ? `${i.eventTitle} · ${i.location}` : i.location,
            },
            { label: "Body part", value: i.bodyPart ?? "—" },
            { label: "Reported by", value: `${i.reportedByName} · ${formatWhen(i.reportedAt)}` },
            { label: "Outcome", value: i.outcome },
          ]}
        />
        <DrawerSection title="What happened">
          <p className="max-w-prose text-sm whitespace-pre-line">{i.description}</p>
        </DrawerSection>
        <DrawerSection title="First aid given">
          <p className="max-w-prose text-sm whitespace-pre-line">{i.firstAidGiven || "None"}</p>
        </DrawerSection>
        <DrawerSection title="Guardian sign-off">
          {i.signOff ? (
            <p className="text-sm">
              {i.signOff.agreed ? "Agreed" : "Disputed"} by {i.signOff.byName} ·{" "}
              {formatWhen(i.signOff.at)}
              {i.signOff.comment ? (
                <span className="type-small mt-1 block text-muted">“{i.signOff.comment}”</span>
              ) : null}
            </p>
          ) : (
            <p className="type-small text-muted">
              Waiting for a guardian to read and sign off the report in the family app.
            </p>
          )}
        </DrawerSection>
        {rtp ? (
          <DrawerSection title="Return-to-play plan">
            <ol aria-label="Return-to-play stages" className="space-y-2">
              {RTP_STAGES.map((s, idx) => {
                const done = rtp.completed.find((c) => c.stage === s.stage);
                const current = !rtp.status.cleared && idx === rtp.status.index;
                return (
                  <li
                    key={s.stage}
                    aria-current={current ? "step" : undefined}
                    className={clsx(
                      "flex items-start gap-3 rounded-md px-3 py-2",
                      current ? "bg-surface-secondary" : undefined,
                    )}
                  >
                    <span
                      aria-hidden
                      className={clsx(
                        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                        done ? "bg-success text-success-foreground" : "border border-separator",
                      )}
                    >
                      {done ? <CircleCheck className="size-3.5" /> : idx + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">
                        {s.label}
                        <span className="sr-only">
                          {done ? " — completed" : current ? " — current stage" : " — not started"}
                        </span>
                      </span>
                      <span className="type-small block text-muted">
                        {done ? `Completed ${formatWhen(done.at)}` : s.detail}
                      </span>
                    </span>
                    {current ? <ToneChip icon={Clock} label="Current" tone="accent" /> : null}
                  </li>
                );
              })}
            </ol>
            {rtp.status.blockedReason && !rtp.status.cleared ? (
              <p className="type-small text-muted" role="status">
                Can't advance yet: {rtp.status.blockedReason}
                {rtp.status.blockedReason.startsWith("At least")
                  ? ` (eligible ${formatWhen(rtp.status.nextEligibleAt)})`
                  : ""}
                .
              </p>
            ) : null}
            <Card className="gap-1 p-3" variant="secondary">
              <p className="type-label text-muted">Medical clearance</p>
              {rtp.medicalClearance ? (
                <p className="text-sm">
                  {rtp.medicalClearance.by} · ref{" "}
                  <span className="font-mono">{rtp.medicalClearance.reference}</span> ·{" "}
                  {formatWhen(rtp.medicalClearance.at)}
                </p>
              ) : (
                <p className="type-small text-muted">
                  Not recorded — full contact needs written clearance from a clinician.
                </p>
              )}
            </Card>
          </DrawerSection>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}

// --- clearance --------------------------------------------------------------------------

type ClearanceValues = { clinician: string; reference: string };

const clearanceFlow = defineCreateFlow<ClearanceValues, IncidentView>({
  id: "safety.rtp-clearance",
  resource: "rtp-clearances",
  tier: "drawer",
  module: "M11",
  title: "Record medical clearance",
  description: "Written clearance from a clinician unlocks full-contact practice.",
  submitLabel: "Record clearance",
  review: false,
  draft: false,
  initialValues: () => ({ clinician: "", reference: "" }),
  steps: [
    {
      id: "clearance",
      title: "Clearance",
      fields: () => [
        {
          kind: "text",
          name: "clinician",
          label: "Clinician",
          placeholder: "Dr. Name, clinic",
          required: true,
          validate: (v) =>
            typeof v === "string" && v.trim().length < 3 ? "Who signed the clearance?" : null,
        },
        {
          kind: "text",
          name: "reference",
          label: "Clearance reference",
          description: "The letter or record number — the document itself stays on file.",
          required: true,
          validate: (v) =>
            typeof v === "string" && v.trim().length < 3 ? "Enter the reference" : null,
        },
      ],
    },
  ],
});

export function RtpClearanceRoute() {
  const { incidentId } = useParams();
  const { incident } = useIncidentFromList(incidentId);
  const record = useRecordRtpClearance();
  const data = useMemo(() => incident ?? undefined, [incident]);
  return (
    <CreateFlow
      data={data}
      flow={clearanceFlow}
      subtitle={
        incident ? `${incident.athleteName} · ${INCIDENT_KIND_LABELS[incident.kind]}` : undefined
      }
      onSubmit={async (v) => {
        await record.mutateAsync({
          incidentId: incidentId!,
          clinician: v.clinician.trim(),
          reference: v.reference.trim(),
        });
        toast.success("Medical clearance recorded");
      }}
    />
  );
}
