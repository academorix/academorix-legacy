import { ResourceKpis } from "@/components/platform";
import type { IncidentView } from "@academorix/api";
import {
  useAdminIncidents,
  useAdvanceRtp,
  useIncidentAttachmentUrl,
  useRecordRtpClearance,
} from "@academorix/api/react";
import {
  INCIDENT_KIND_LABELS,
  RTP_STAGES,
  type IncidentKind,
  type IncidentStatus,
} from "@academorix/domain";
import { ArrowRight, CircleCheck, Clock, FileCheck, Picture } from "@gravity-ui/icons";
import { Card } from "@heroui/react";
import { errorSentence, notify } from "@/components/platform/notify";
import { clsx } from "clsx";
import { useMemo } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import { moduleOn } from "@/lib/config";
import { useT } from "@/lib/i18n";
import { serverText } from "@/lib/server-text";

import { useAllowed } from "../athletes/use-allowed";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  INCIDENT_STATUS_LABEL,
  IncidentStatusChip,
  ToneChip,
  formatWhen,
  useSafetyLabels,
} from "./kit";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useSafetyLabels>;

const stageLabel = (t: Translate, s: (typeof RTP_STAGES)[number]) =>
  t.dynamic(`console.care.safety.incidents.stage.${s.stage}`, s.label);
const stageDetail = (t: Translate, s: (typeof RTP_STAGES)[number]) =>
  t.dynamic(`console.care.safety.incidents.stageDetail.${s.stage}`, s.detail);

/*
 * Incident reports (academy-wide) with the guardian sign-off and the concussion
 * return-to-play plan:
 *   /health/incidents                           list
 *   /health/incidents/:incidentId               detail drawer (sign-off, RTP stepper, advance)
 *   /health/incidents/:incidentId/clearance     record written medical clearance (drawer flow)
 */

function rtpSummary(t: Translate, i: IncidentView): string {
  if (!i.rtp) return "";
  if (i.rtp.status.cleared) return t("console.care.safety.incidents.clearedToPlay");
  const stage = RTP_STAGES[i.rtp.status.index]!;
  return `${stageLabel(t, stage)} (${i.rtp.status.index + 1}/${RTP_STAGES.length})`;
}

function RtpCell({ i }: { i: IncidentView }) {
  const t = useT();
  if (!i.rtp) return <span className="text-muted">—</span>;
  if (i.rtp.status.cleared)
    return (
      <ToneChip
        icon={CircleCheck}
        label={t("console.care.safety.incidents.clearedToPlay")}
        tone="success"
      />
    );
  const needsClearance =
    RTP_STAGES[i.rtp.status.index]!.stage === "full_contact" && !i.rtp.medicalClearance;
  return (
    <span className="flex flex-col gap-1">
      <span className="text-sm">{rtpSummary(t, i)}</span>
      {needsClearance ? (
        <ToneChip
          icon={FileCheck}
          label={t("console.care.safety.incidents.awaitingMedicalClearance")}
          tone="warning"
        />
      ) : null}
    </span>
  );
}

const columns = (t: Translate, labels: Labels): readonly ResourceColumn<IncidentView>[] => [
  {
    id: "athlete",
    header: t("console.care.safety.incidents.athlete"),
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
    header: t("console.care.safety.incidents.type"),
    card: "subtitle",
    value: (i) => labels.incidentKind(i.kind),
    cell: (i) => (
      <span>
        {labels.incidentKind(i.kind)}
        {i.suspectedConcussion ? (
          <span className="type-small block text-danger">
            {t("console.care.safety.incidents.suspectedConcussion")}
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "occurred",
    header: t("console.care.safety.incidents.occurred"),
    sortable: true,
    value: (i) => i.occurredAt,
    cell: (i) => <span className="text-sm">{formatWhen(i.occurredAt)}</span>,
  },
  {
    id: "reporter",
    header: t("console.care.safety.incidents.reportedBy"),
    card: "field",
    value: (i) => i.reportedByName,
  },
  {
    id: "signoff",
    header: t("console.care.safety.incidents.guardianSignOff"),
    card: "status",
    value: (i) => labels.incidentStatus(i.status),
    cell: (i) => <IncidentStatusChip status={i.status} />,
  },
  {
    id: "rtp",
    header: t("console.care.safety.incidents.returnToPlay"),
    card: "field",
    value: (i) => rtpSummary(t, i),
    cell: (i) => <RtpCell i={i} />,
  },
];

export function IncidentsView() {
  const t = useT();
  const labels = useSafetyLabels();
  const cols = useMemo(() => columns(t, labels), [t, labels]);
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
        description={t("console.care.safety.incidents.description")}
        module="M11"
        status="live"
        title={t("console.care.safety.incidents.title")}
      />
      <ResourceKpis
        items={[
          { id: "total", label: t("console.safety.incidents.kpi.total"), value: (r) => r.length },
          {
            id: "awaiting",
            label: t("console.safety.incidents.kpi.awaiting"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "awaiting_sign_off").length,
          },
          {
            id: "concussion",
            label: t("console.safety.incidents.kpi.concussion"),
            warn: "danger",
            value: (r) => r.filter((x) => x.suspectedConcussion).length,
          },
          {
            id: "disputed",
            label: t("console.safety.incidents.kpi.disputed"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "disputed").length,
          },
        ]}
        label={t("console.safety.incidents.kpi.label")}
        rows={incidents.rows}
      />
      <ResourceTable
        ariaLabel={t("console.care.safety.incidents.reports")}
        columns={cols}
        csvFilename="incidents"
        empty={{
          title: t("console.care.safety.incidents.empty"),
          description: t("console.care.safety.incidents.emptyWhy"),
        }}
        filters={[
          {
            id: "kind",
            label: t("console.care.safety.incidents.type"),
            allLabel: t("console.care.safety.incidents.allTypes"),
            options: (Object.keys(INCIDENT_KIND_LABELS) as IncidentKind[]).map((id) => ({
              id,
              label: labels.incidentKind(id),
            })),
            match: (i, v) => i.kind === v,
          },
          {
            id: "status",
            label: t("console.care.safety.incidents.signOff"),
            allLabel: t("console.care.safety.incidents.anySignOff"),
            options: (Object.keys(INCIDENT_STATUS_LABEL) as IncidentStatus[]).map((id) => ({
              id,
              label: labels.incidentStatus(id),
            })),
            match: (i, v) => i.status === v,
          },
          {
            id: "rtp",
            label: t("console.care.safety.incidents.returnToPlay"),
            allLabel: t("console.care.safety.incidents.allIncidents"),
            options: [
              { id: "active", label: t("console.care.safety.incidents.planInProgress") },
              { id: "clearance", label: t("console.care.safety.incidents.awaitingClearance") },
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
        searchPlaceholder={t("console.care.safety.incidents.searchPlaceholder")}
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
  const t = useT();
  const { incidentId } = useParams();
  return (
    <RouteDrawer ariaLabel={t("console.care.safety.incidents.incident")} size="lg">
      <IncidentDetail id={incidentId} />
      {/* clearance renders here, nested over the detail. */}
      <Outlet />
    </RouteDrawer>
  );
}

function IncidentDetail({ id }: { id: string | undefined }) {
  const t = useT();
  const labels = useSafetyLabels();
  const navigate = useNavigate();
  const { list, incident: i } = useIncidentFromList(id);
  const advance = useAdvanceRtp();
  const canManage = useAllowed("rtp-clearances", "create");

  if (list.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.incidents.close")}
        title={t("console.care.safety.incidents.incident")}
      >
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      </ResourceDrawer>
    );
  if (list.isPending)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.incidents.close")}
        title={t("console.care.safety.incidents.incident")}
      >
        <RowsSkeleton label={t("console.care.safety.incidents.loading")} rows={6} />
      </ResourceDrawer>
    );
  if (!i)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.incidents.close")}
        title={t("console.care.safety.incidents.incident")}
      >
        <p className="type-small text-muted">{t("console.care.safety.incidents.notFound")}</p>
      </ResourceDrawer>
    );

  const rtp = i.rtp;
  const needsClearance = Boolean(rtp && !rtp.medicalClearance && !rtp.status.cleared);

  const doAdvance = async () => {
    try {
      const r = await advance.mutateAsync({ incidentId: i.id });
      notify.success(
        r.rtp?.status.cleared
          ? t("console.care.safety.incidents.athleteCleared", { name: i.athleteName })
          : t("console.care.safety.incidents.movedTo", {
              stage: stageLabel(t, RTP_STAGES[r.rtp?.status.index ?? 0]!),
            }),
      );
    } catch (e) {
      notify.danger(t("console.care.safety.incidents.advanceFailed"), {
        description: errorSentence(e),
      });
    }
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.care.safety.incidents.close")}
      meta={
        <>
          <IncidentStatusChip status={i.status} />
          {i.suspectedConcussion ? (
            <ToneChip
              icon={Clock}
              label={t("console.care.safety.incidents.suspectedConcussion")}
              tone="danger"
            />
          ) : null}
        </>
      }
      primary={
        canManage && rtp && !rtp.status.cleared
          ? {
              label: t("console.care.safety.incidents.advanceStage"),
              icon: <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />,
              onPress: () => void doAdvance(),
              isPending: advance.isPending,
              isDisabled: !rtp.status.canAdvance,
            }
          : undefined
      }
      secondary={
        canManage && needsClearance && moduleOn("medicalRecords")
          ? [
              {
                label: t("console.care.safety.incidents.recordClearance"),
                icon: <FileCheck aria-hidden className="size-4" />,
                onPress: () => void navigate("clearance"),
              },
            ]
          : undefined
      }
      subtitle={`${labels.incidentKind(i.kind)} · ${formatWhen(i.occurredAt)}`}
      title={i.athleteName}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            {
              label: t("console.care.safety.incidents.where"),
              value: i.eventTitle ? `${i.eventTitle} · ${i.location}` : i.location,
            },
            { label: t("console.care.safety.incidents.bodyPart"), value: i.bodyPart ?? "—" },
            {
              label: t("console.care.safety.incidents.reportedBy"),
              value: `${i.reportedByName} · ${formatWhen(i.reportedAt)}`,
            },
            { label: t("console.care.safety.incidents.outcome"), value: i.outcome },
          ]}
        />
        <DrawerSection title={t("console.care.safety.incidents.whatHappened")}>
          <p className="max-w-prose type-small whitespace-pre-line">{i.description}</p>
        </DrawerSection>
        <DrawerSection title={t("console.care.safety.incidents.firstAid")}>
          <p className="max-w-prose type-small whitespace-pre-line">
            {i.firstAidGiven || t("console.care.safety.incidents.none")}
          </p>
        </DrawerSection>
        {i.attachmentFileIds.length ? (
          <DrawerSection title={t("console.care.safety.incidents.photos")}>
            <div className="flex flex-wrap gap-2">
              {i.attachmentFileIds.map((id, n) => (
                <IncidentPhotoLink key={id} incidentId={i.id} fileId={id} n={n + 1} />
              ))}
            </div>
          </DrawerSection>
        ) : null}
        <DrawerSection title={t("console.care.safety.incidents.guardianSignOff")}>
          {i.signOff ? (
            <p className="type-small">
              {i.signOff.agreed
                ? t("console.care.safety.incidents.agreedBy", { name: i.signOff.byName })
                : t("console.care.safety.incidents.disputedBy", { name: i.signOff.byName })}{" "}
              · {formatWhen(i.signOff.at)}
              {i.signOff.comment ? (
                <span className="type-small mt-1 block text-muted">“{i.signOff.comment}”</span>
              ) : null}
            </p>
          ) : (
            <p className="type-small text-muted">
              {t("console.care.safety.incidents.waitingSignOff")}
            </p>
          )}
        </DrawerSection>
        {rtp ? (
          <DrawerSection title={t("console.care.safety.incidents.rtpPlan")}>
            <ol aria-label={t("console.care.safety.incidents.rtpStages")} className="space-y-2">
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
                        {stageLabel(t, s)}
                        <span className="sr-only">
                          {" — "}
                          {done
                            ? t("console.care.safety.incidents.stageCompleted")
                            : current
                              ? t("console.care.safety.incidents.stageCurrent")
                              : t("console.care.safety.incidents.stageNotStarted")}
                        </span>
                      </span>
                      <span className="type-small block text-muted">
                        {done
                          ? t("console.care.safety.incidents.completedAt", {
                              when: formatWhen(done.at),
                            })
                          : stageDetail(t, s)}
                      </span>
                    </span>
                    {current ? (
                      <ToneChip
                        icon={Clock}
                        label={t("console.care.safety.incidents.current")}
                        tone="accent"
                      />
                    ) : null}
                  </li>
                );
              })}
            </ol>
            {rtp.status.blockedReason && !rtp.status.cleared ? (
              <p className="type-small text-muted" role="status">
                {t("console.care.safety.incidents.cantAdvance", {
                  reason: serverText(rtp.status.blockedReason),
                })}
                {rtp.status.blockedReason.startsWith("At least")
                  ? ` (${t("console.care.safety.incidents.eligibleAt", { when: formatWhen(rtp.status.nextEligibleAt) })})`
                  : ""}
                .
              </p>
            ) : null}
            <Card className="gap-1 p-3" variant="secondary">
              <p className="type-label text-muted">
                {t("console.care.safety.incidents.medicalClearance")}
              </p>
              {rtp.medicalClearance ? (
                <p className="type-small">
                  {rtp.medicalClearance.by} · {t("console.care.safety.incidents.ref")}{" "}
                  <span className="font-mono">{rtp.medicalClearance.reference}</span> ·{" "}
                  {formatWhen(rtp.medicalClearance.at)}
                </p>
              ) : (
                <p className="type-small text-muted">
                  {t("console.care.safety.incidents.notRecorded")}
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

const clearanceFlow = (t: Translate) =>
  defineCreateFlow<ClearanceValues, IncidentView>({
    id: "safety.rtp-clearance",
    resource: "rtp-clearances",
    tier: "drawer",
    module: "M11",
    title: t("console.care.safety.incidents.recordClearance"),
    description: t("console.care.safety.incidents.clearanceFlowDescription"),
    submitLabel: t("console.care.safety.incidents.recordClearanceShort"),
    review: false,
    draft: false,
    initialValues: () => ({ clinician: "", reference: "" }),
    steps: [
      {
        id: "clearance",
        title: t("console.care.safety.incidents.clearance"),
        fields: () => [
          {
            kind: "text",
            name: "clinician",
            label: t("console.care.safety.incidents.clinician"),
            placeholder: t("console.care.safety.incidents.clinicianPlaceholder"),
            required: true,
            validate: (v) =>
              typeof v === "string" && v.trim().length < 3
                ? t("console.care.safety.incidents.clinicianError")
                : null,
          },
          {
            kind: "text",
            name: "reference",
            label: t("console.care.safety.incidents.clearanceReference"),
            description: t("console.care.safety.incidents.clearanceReferenceHint"),
            required: true,
            validate: (v) =>
              typeof v === "string" && v.trim().length < 3
                ? t("console.care.safety.incidents.referenceError")
                : null,
          },
        ],
      },
    ],
  });

export function RtpClearanceRoute() {
  const t = useT();
  const labels = useSafetyLabels();
  const flow = useMemo(() => clearanceFlow(t), [t]);
  const { incidentId } = useParams();
  const { incident } = useIncidentFromList(incidentId);
  const record = useRecordRtpClearance();
  const data = useMemo(() => incident ?? undefined, [incident]);
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={
        incident ? `${incident.athleteName} · ${labels.incidentKind(incident.kind)}` : undefined
      }
      onSubmit={async (v, { idempotencyKey }) => {
        await record.mutateAsync({
          idempotencyKey,
          incidentId: incidentId!,
          clinician: v.clinician.trim(),
          reference: v.reference.trim(),
        });
        notify.success(t("console.care.safety.incidents.clearanceRecorded"));
      }}
    />
  );
}

/** A photo on the report: signed per read by safety (which logs the staff read). */
function IncidentPhotoLink({
  incidentId,
  fileId,
  n,
}: {
  incidentId: string;
  fileId: string;
  n: number;
}) {
  const t = useT();
  const url = useIncidentAttachmentUrl(incidentId, fileId);
  const cls =
    "inline-flex items-center gap-1 rounded-md border border-separator px-2 py-1 type-caption";
  const label = (
    <>
      <Picture aria-hidden className="size-3.5 shrink-0" />
      {t("console.care.safety.incidents.photoLink", { n })}
    </>
  );
  return url.data ? (
    <a
      aria-label={t("console.care.safety.incidents.photoA11y", { n })}
      className={`${cls} hover:bg-surface-secondary`}
      href={url.data.url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {label}
    </a>
  ) : (
    <span className={`${cls} text-muted`}>{label}</span>
  );
}
