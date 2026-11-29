import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import { SummaryTable } from "@/components/platform/summary-table";
import type { GradingCandidateView, GradingSessionDetail } from "@academorix/api";
import {
  useCancelGrading,
  useCompleteGrading,
  useGrading,
  useGradingReadiness,
  useRecordGradingResult,
  useUpdateGrading,
} from "@academorix/api/react";
import type { GradingOutcome, Id } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button, Checkbox } from "@heroui/react";
import { useState } from "react";
import { useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate } from "../format";
import { ReasonDialog } from "../reason-dialog";
import { DetailSkeleton, ErrorNote } from "../ui";
import { GradingOutcomeChip, GradingStatusChip } from "./grading-kit";

/*
 * A grading's record (view 3 of 3): /development/gradings/:gradingId, a wide drawer over the list.
 * Recording each result, complete or cancel (students are chosen when planning; "Add more" below adds late ones). Planning lives in grading-plan.tsx and the
 * list in gradings-view.tsx; the three never share a screen.
 */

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
      title={t("console.gradings.addMore")}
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
