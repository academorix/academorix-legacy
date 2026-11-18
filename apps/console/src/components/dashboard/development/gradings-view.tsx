import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import { SummaryTable } from "@/components/platform/summary-table";
import type {
  GradingCandidateView,
  GradingSessionDetail,
  GradingSessionRow,
} from "@academorix/api";
import {
  useAdminTeams,
  useAthleteGradings,
  useCancelGrading,
  useCompleteGrading,
  useCreateGrading,
  useGrading,
  useGradingReadiness,
  useGradings,
  useRecordGradingResult,
  useUpdateGrading,
} from "@academorix/api/react";
import {
  gradeLadder,
  sport,
  type GradingOutcome,
  type GradingSessionStatus,
  type Id,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Plus } from "@gravity-ui/icons";
import { Button, Card, Checkbox, Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { DetailSkeleton, ErrorNote } from "../ui";
import { PickSelect } from "./kit";
import { academyToday } from "../datetime";

/*
 * Development → Gradings (row 2.34)
 *   /development/gradings              gradings (all teams, or one) · "ready to grade" for a team
 *   /development/gradings/new          plan a grading (drawer flow)
 *   /development/gradings/:gradingId   enter students, record results, complete / cancel (drawer)
 * Only sports whose card has an ordered grade (`gradeLadder`) can be graded. A pass moves the
 * card to the next grade with no stripes and issues the grading certificate; it is final, so
 * it asks first. The server decides who may run a grading (`canManage`).
 */

const STATUS_LABEL: Record<GradingSessionStatus, AcademorixMessageKey> = {
  planned: "console.gradings.status.planned",
  completed: "console.gradings.status.completed",
  cancelled: "console.gradings.status.cancelled",
};

const OUTCOME_LABEL: Record<GradingOutcome, AcademorixMessageKey> = {
  pending: "console.gradings.outcome.pending",
  passed: "console.gradings.outcome.passed",
  failed: "console.gradings.outcome.failed",
  absent: "console.gradings.outcome.absent",
};

const OUTCOME_TONE: Record<GradingOutcome, "default" | "success" | "warning" | "danger"> = {
  pending: "default",
  passed: "success",
  failed: "warning",
  absent: "default",
};

export function GradingStatusChip({ status }: { status: GradingSessionStatus }) {
  const t = useT();
  return (
    <Chip
      color={status === "completed" ? "success" : status === "cancelled" ? "default" : "accent"}
      size="sm"
      variant="soft"
    >
      <Chip.Label>{t(STATUS_LABEL[status])}</Chip.Label>
    </Chip>
  );
}

export function GradingOutcomeChip({ outcome }: { outcome: GradingOutcome }) {
  const t = useT();
  return (
    <Chip color={OUTCOME_TONE[outcome]} size="sm" variant="soft">
      <Chip.Label>{t(OUTCOME_LABEL[outcome])}</Chip.Label>
    </Chip>
  );
}

/** Teams whose sport has grades to test. */
function useGradedTeams() {
  const teams = useAdminTeams();
  const graded = useMemo(
    () =>
      (teams.data ?? [])
        .filter((r) => gradeLadder(r.team.sportKey) !== null)
        .map((r) => ({
          id: r.team.id as string,
          label: r.team.name,
          description: `${sport(r.team.sportKey).name} · ${r.branchName}`,
        })),
    [teams.data],
  );
  return { teams, graded };
}

// --- list ----------------------------------------------------------------------------------------

export function GradingsView() {
  const t = useT();
  const navigate = useNavigate();
  const { teams, graded } = useGradedTeams();
  const [teamId, setTeamId] = useState<string>("all");
  const q = useGradings(teamId === "all" ? undefined : { teamId: teamId as Id<"team"> });
  const rows = q.data ?? [];
  const list = useResource({ noun: "grading", plural: "gradings", module: "M11", list: q });
  const figure = (v: number) => (q.data ? v : q.isPending ? undefined : null);

  const columns: readonly ResourceColumn<GradingSessionRow>[] = [
    {
      id: "title",
      header: t("console.gradings.col.grading"),
      isPrimary: true,
      minWidth: 200,
      value: (s) => s.title,
      cell: (s) => (
        <span>
          <span className="font-semibold">{s.title}</span>
          <span className="type-small block text-muted">
            {s.teamName} · {sport(s.sportKey).name}
          </span>
        </span>
      ),
    },
    {
      id: "heldOn",
      header: t("console.gradings.col.date"),
      sortable: true,
      value: (s) => s.heldOn,
      cell: (s) => <span className="type-data">{formatDate(s.heldOn)}</span>,
    },
    {
      id: "students",
      header: t("console.gradings.col.students"),
      align: "end",
      value: (s) => s.tally.candidates,
    },
    {
      id: "passed",
      header: t("console.gradings.col.passed"),
      align: "end",
      value: (s) => s.tally.passed,
    },
    {
      id: "status",
      header: t("console.gradings.col.status"),
      card: "status",
      value: (s) => t(STATUS_LABEL[s.status]),
      cell: (s) => <GradingStatusChip status={s.status} />,
    },
  ];

  return (
    <PageShell
      actions={
        graded.length ? (
          <Button onPress={() => void navigate("new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.gradings.new")}
          </Button>
        ) : undefined
      }
      description={t("console.gradings.description")}
      title={t("console.gradings.title")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label={t("console.gradings.figures")}>
          <MetricKpi
            label={t("console.gradings.kpi.planned")}
            value={figure(rows.filter((s) => s.status === "planned").length)}
          />
          <MetricKpi
            label={t("console.gradings.kpi.students")}
            value={figure(rows.reduce((n, s) => n + s.tally.candidates, 0))}
          />
          <MetricKpi
            label={t("console.gradings.kpi.passed")}
            value={figure(rows.reduce((n, s) => n + s.tally.passed, 0))}
          />
        </KpiStrip>
        <PickSelect
          label={t("console.gradings.team")}
          options={[{ id: "all", label: t("console.gradings.allTeams") }, ...graded]}
          value={teamId}
          onChange={setTeamId}
        />
        {teamId !== "all" ? <ReadyToGrade teamId={teamId as Id<"team">} /> : null}
        <PageState
          error={q.error}
          isPending={q.isPending || teams.isPending}
          label={t("console.gradings.loading")}
          onRetry={() => void q.refetch()}
        >
          {rows.length === 0 ? (
            <Card>
              <EmptyState
                pictogram="exam"
                title={t("console.gradings.empty")}
                why={
                  graded.length
                    ? t("console.gradings.emptyWhy")
                    : t("console.gradings.noGradedTeams")
                }
              />
            </Card>
          ) : (
            <ResourceTable
              ariaLabel={t("console.gradings.title")}
              columns={columns}
              csvFilename="gradings"
              empty={{ title: t("console.gradings.empty") }}
              getRowId={(s) => s.id}
              initialSort={{ column: "heldOn", direction: "descending" }}
              resource={list}
              selectable={false}
              onView={(s) => void navigate(s.id)}
            />
          )}
        </PageState>
      </div>
    </PageShell>
  );
}

/** The team's students and where they stand — who is ready for the next grade. */
function ReadyToGrade({ teamId }: { teamId: Id<"team"> }) {
  const t = useT();
  const q = useGradingReadiness(teamId);
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.gradings.loadingReady")}
      rows={3}
      onRetry={() => void q.refetch()}
    >
      {q.data ? <ReadyToGradeBody data={q.data} /> : null}
    </PageState>
  );
}

function ReadyToGradeBody({
  data,
}: {
  data: NonNullable<ReturnType<typeof useGradingReadiness>["data"]>;
}) {
  const t = useT();
  const ready = data.students.filter((s) => s.readyToGrade);
  return (
    <Card className="space-y-3 p-4">
      <p className="font-semibold">{t("console.gradings.readyTitle", { count: ready.length })}</p>
      {data.students.length === 0 ? (
        <p className="type-small text-muted">{t("console.gradings.noStudents")}</p>
      ) : (
        <SummaryTable
          caption={t("console.gradings.readyTitle", { count: ready.length })}
          columns={[
            {
              id: "name",
              header: t("console.gradings.col.student"),
              cell: (s) => <span className="font-semibold">{s.athleteName}</span>,
            },
            {
              id: "grade",
              header: t("console.gradings.col.grade"),
              cell: (s) =>
                s.grade
                  ? t("console.gradings.gradeStripes", {
                      grade: s.grade,
                      stripes: s.stripes,
                      max: s.maxStripes,
                    })
                  : "—",
            },
            {
              id: "next",
              header: t("console.gradings.col.next"),
              cell: (s) => s.next ?? "—",
            },
            {
              id: "state",
              header: t("console.gradings.col.state"),
              cell: (s) =>
                s.inSessionId ? (
                  <span className="type-small">{t("console.gradings.entered")}</span>
                ) : s.readyToGrade ? (
                  <Chip color="success" size="sm" variant="soft">
                    <Chip.Label>{t("console.gradings.ready")}</Chip.Label>
                  </Chip>
                ) : (
                  <span className="type-small text-muted">{s.blocker ?? "—"}</span>
                ),
            },
          ]}
          getRowId={(s) => s.enrollmentId}
          rows={data.students}
        />
      )}
    </Card>
  );
}

// --- create (drawer flow) ------------------------------------------------------------------------

type GradingValues = {
  teamId: string | null;
  title: string;
  heldOn: string;
  examinerName: string;
};

export function GradingCreateRoute() {
  const t = useT();
  const { graded } = useGradedTeams();
  const create = useCreateGrading();
  const flow = useMemo(
    () =>
      defineCreateFlow<GradingValues, null>({
        id: "development.grading",
        resource: "gradings",
        tier: "drawer",
        module: "M11",
        title: t("console.gradings.newTitle"),
        submitLabel: t("console.gradings.create"),
        review: false,
        draft: false,
        initialValues: () => ({
          teamId: null,
          title: "",
          heldOn: academyToday(),
          examinerName: "",
        }),
        steps: [
          {
            id: "grading",
            title: t("console.gradings.details"),
            fields: () => [
              {
                kind: "select",
                name: "teamId",
                label: t("console.gradings.team"),
                required: true,
                options: graded,
              },
              {
                kind: "text",
                name: "title",
                label: t("console.gradings.name"),
                required: true,
                placeholder: t("console.gradings.namePlaceholder"),
              },
              { kind: "date", name: "heldOn", label: t("console.gradings.date"), required: true },
              {
                kind: "text",
                name: "examinerName",
                label: t("console.gradings.examiner"),
                description: t("console.gradings.examinerHint"),
              },
            ],
          },
        ],
      }),
    [t, graded],
  );
  return (
    <CreateFlow
      data={null}
      flow={flow}
      onSubmit={async (v: GradingValues, { idempotencyKey }) => {
        const d = await create.mutateAsync({
          idempotencyKey,
          teamId: v.teamId as Id<"team">,
          title: v.title,
          heldOn: v.heldOn,
          examinerName: v.examinerName,
        });
        notify.success(t("console.gradings.created", { title: d.session.title }));
        return { to: `/development/gradings/${d.session.id}` };
      }}
    />
  );
}

// --- detail (drawer) -----------------------------------------------------------------------------

export function GradingDetailRoute() {
  const t = useT();
  const { gradingId } = useParams();
  const q = useGrading(gradingId as Id<"gradingSession">);
  return (
    <RouteDrawer kind="grading" ariaLabel={t("console.gradings.col.grading")} size="xl">
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.gradings.col.grading")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.gradings.col.grading")}
        >
          <DetailSkeleton label={t("console.gradings.loading")} rows={8} />
        </ResourceDrawer>
      ) : (
        <GradingBody d={q.data} />
      )}
    </RouteDrawer>
  );
}

type Pending = { c: GradingCandidateView; outcome: Exclude<GradingOutcome, "pending"> };

function GradingBody({ d }: { d: GradingSessionDetail }) {
  const t = useT();
  const s = d.session;
  const record = useRecordGradingResult();
  const complete = useCompleteGrading();
  const cancel = useCancelGrading();
  const update = useUpdateGrading();
  const [pending, setPending] = useState<Pending | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [completing, setCompleting] = useState(false);

  const resultLabel: Record<Exclude<GradingOutcome, "pending">, AcademorixMessageKey> = {
    passed: "console.gradings.markPassed",
    failed: "console.gradings.markFailed",
    absent: "console.gradings.markAbsent",
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.rest.common.close")}
      meta={<GradingStatusChip status={s.status} />}
      primary={
        s.canManage
          ? {
              label: t("console.gradings.complete"),
              isPending: completing,
              onPress: () => {
                setCompleting(true);
                complete
                  .mutateAsync({ id: s.id, version: s.version })
                  .then(() => notify.success(t("console.gradings.completed")))
                  .catch((e: unknown) => notify.apiError(e))
                  .finally(() => setCompleting(false));
              },
            }
          : undefined
      }
      secondary={
        s.canManage && s.tally.passed === 0
          ? [
              {
                label: t("console.gradings.cancel"),
                variant: "danger-soft",
                onPress: () => setCancelling(true),
              },
            ]
          : undefined
      }
      subtitle={`${s.teamName} · ${formatDate(s.heldOn)}`}
      title={s.title}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            { label: t("console.gradings.examiner"), value: s.examinerName || "—" },
            { label: t("console.gradings.ladder"), value: d.ladder.order.join(" → "), wide: true },
            {
              label: t("console.gradings.col.students"),
              value: t("console.gradings.tally", {
                passed: s.tally.passed,
                failed: s.tally.failed,
                absent: s.tally.absent,
                pending: s.tally.pending,
              }),
              wide: true,
            },
          ]}
        />
        <DrawerSection title={t("console.gradings.students")}>
          {d.candidates.length === 0 ? (
            <EmptyState
              pictogram="exam"
              title={t("console.gradings.noCandidates")}
              why={s.canManage ? t("console.gradings.noCandidatesWhy") : undefined}
            />
          ) : (
            <SummaryTable
              caption={t("console.gradings.students")}
              columns={[
                {
                  id: "name",
                  header: t("console.gradings.col.student"),
                  cell: (c) => <span className="font-semibold">{c.athleteName}</span>,
                },
                {
                  id: "from",
                  header: t("console.gradings.col.from"),
                  cell: (c) => c.fromGrade,
                },
                {
                  id: "to",
                  header: t("console.gradings.col.to"),
                  cell: (c) => c.toGrade ?? "—",
                },
                {
                  id: "outcome",
                  header: t("console.gradings.col.result"),
                  cell: (c) => <GradingOutcomeChip outcome={c.outcome} />,
                },
                {
                  id: "actions",
                  header: t("console.gradings.col.record"),
                  cell: (c) =>
                    s.canManage && c.outcome !== "passed" ? (
                      <div className="flex flex-wrap gap-1">
                        {(["passed", "failed", "absent"] as const).map((o) => (
                          <Button
                            key={o}
                            aria-label={t("console.gradings.recordFor", {
                              result: t(resultLabel[o]),
                              name: c.athleteName,
                            })}
                            isDisabled={c.outcome === o}
                            size="sm"
                            variant={o === "passed" ? "primary" : "tertiary"}
                            onPress={() => setPending({ c, outcome: o })}
                          >
                            {t(resultLabel[o])}
                          </Button>
                        ))}
                      </div>
                    ) : (
                      <span className="type-small text-muted">{c.note ?? ""}</span>
                    ),
                },
              ]}
              getRowId={(c) => c.id}
              rows={d.candidates}
            />
          )}
        </DrawerSection>
        {s.canManage ? (
          <EnterStudents
            d={d}
            pending={update.isPending}
            onEnter={(add) =>
              update
                .mutateAsync({ id: s.id, version: s.version, add })
                .then(() =>
                  notify.success(t("console.gradings.enteredToast", { count: add.length })),
                )
                .catch((e: unknown) => notify.apiError(e))
            }
          />
        ) : null}
      </div>
      <ReasonDialog
        body={
          pending?.outcome === "passed"
            ? t("console.gradings.passBody", {
                name: pending.c.athleteName,
                grade: pending.c.fromGrade,
              })
            : undefined
        }
        confirmLabel={pending ? t(resultLabel[pending.outcome]) : ""}
        isOpen={pending !== null}
        reasonLabel={t("console.gradings.note")}
        reasonHint={t("console.gradings.noteHint")}
        reasonRequired={false}
        title={
          pending
            ? t("console.gradings.recordTitle", {
                result: t(resultLabel[pending.outcome]),
                name: pending.c.athleteName,
              })
            : ""
        }
        tone="default"
        onConfirm={async (note) => {
          if (!pending) return;
          try {
            await record.mutateAsync({
              id: s.id,
              candidateId: pending.c.id,
              outcome: pending.outcome,
              note: note || null,
            });
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
          notify.success(
            pending.outcome === "passed"
              ? t("console.gradings.passedToast", { name: pending.c.athleteName })
              : t("console.gradings.recorded"),
          );
        }}
        onOpenChange={(o) => !o && setPending(null)}
      />
      <ReasonDialog
        confirmLabel={t("console.gradings.cancel")}
        isOpen={cancelling}
        title={t("console.gradings.cancelTitle", { title: s.title })}
        onConfirm={async (reason) => {
          try {
            await cancel.mutateAsync({ id: s.id, version: s.version, reason });
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
          notify.success(t("console.gradings.cancelled"));
        }}
        onOpenChange={setCancelling}
      />
    </ResourceDrawer>
  );
}

/** Pick ready students of the team and enter them in the grading. */
function EnterStudents({
  d,
  pending,
  onEnter,
}: {
  d: GradingSessionDetail;
  pending: boolean;
  onEnter: (add: Id<"enrollment">[]) => Promise<unknown>;
}) {
  const t = useT();
  const q = useGradingReadiness(d.session.teamId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const entered = new Set(d.candidates.map((c) => c.enrollmentId as string));
  const ready = (q.data?.students ?? []).filter(
    (s) => s.readyToGrade && !entered.has(s.enrollmentId) && !s.inSessionId,
  );
  return (
    <DrawerSection
      action={
        <Button
          isDisabled={picked.size === 0}
          isPending={pending}
          size="sm"
          onPress={() =>
            void onEnter([...picked] as Id<"enrollment">[]).then(() => setPicked(new Set()))
          }
        >
          {t("console.gradings.enter", { count: picked.size })}
        </Button>
      }
      title={t("console.gradings.readyToEnter")}
    >
      <PageState error={q.error} isPending={q.isPending} onRetry={() => void q.refetch()} rows={2}>
        {ready.length === 0 ? (
          <p className="type-small text-muted">{t("console.gradings.noneReady")}</p>
        ) : (
          <ul className="space-y-2">
            {ready.map((s) => (
              <li key={s.enrollmentId}>
                <Checkbox
                  isSelected={picked.has(s.enrollmentId)}
                  onChange={(on) =>
                    setPicked((p) => {
                      const next = new Set(p);
                      if (on) next.add(s.enrollmentId);
                      else next.delete(s.enrollmentId);
                      return next;
                    })
                  }
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="type-small">
                      {s.athleteName}
                      <span className="type-small ms-2 text-muted">
                        {s.grade} → {s.next ?? "—"}
                      </span>
                    </span>
                  </Checkbox.Content>
                </Checkbox>
              </li>
            ))}
          </ul>
        )}
      </PageState>
    </DrawerSection>
  );
}

/** An athlete's gradings (newest first) — shown on their development page. Empty → nothing. */
export function GradingHistory({ athleteId }: { athleteId: Id<"athlete"> }) {
  const t = useT();
  const q = useAthleteGradings(athleteId);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data || q.data.length === 0) return null;
  return (
    <DrawerSection title={t("console.gradings.history")}>
      <SummaryTable
        caption={t("console.gradings.history")}
        columns={[
          {
            id: "date",
            header: t("console.gradings.col.date"),
            cell: (g) => <span className="type-data">{formatDate(g.heldOn)}</span>,
          },
          { id: "title", header: t("console.gradings.col.grading"), cell: (g) => g.title },
          {
            id: "grade",
            header: t("console.gradings.col.grade"),
            cell: (g) => (g.toGrade ? `${g.fromGrade} → ${g.toGrade}` : g.fromGrade),
          },
          {
            id: "result",
            header: t("console.gradings.col.result"),
            cell: (g) => <GradingOutcomeChip outcome={g.outcome} />,
          },
          { id: "note", header: t("console.gradings.note"), cell: (g) => g.note ?? "" },
        ]}
        getRowId={(g) => g.candidateId}
        rows={q.data}
      />
    </DrawerSection>
  );
}
