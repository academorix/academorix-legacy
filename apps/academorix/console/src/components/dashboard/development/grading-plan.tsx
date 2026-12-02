import { notify } from "@/components/platform";
import { PageState } from "@/components/platform/page-states";
import { useCreateGrading, useGradingReadiness, useUpdateGrading } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Checkbox } from "@heroui/react";
import { useEffect, useMemo } from "react";

import { useT } from "@/components/i18n/i18n";

import { academyToday } from "../datetime";
import { CreateFlow, defineCreateFlow } from "../flows";
import type { StepRenderProps } from "../flows/types";
import { useGradedTeams } from "./grading-kit";
import { eligibleStudents, preselectedIds, pruneSelection, toggleId } from "./grading-plan-model";

/*
 * Plan a grading (view 2 of 3): /development/gradings/new, a drawer flow with its own submit.
 * Step 1 names the grading, step 2 chooses its students (ready ones start ticked); it then ends on the
 * new grading's record, where results are recorded. The record can still add more students later.
 */

type GradingValues = {
  teamId: string | null;
  title: string;
  heldOn: string;
  examinerName: string;
  /** Enrollment ids ticked in step 2. */
  enrollmentIds: string[];
  /** The team the ticks were preselected for, so a changed team starts over. */
  pickedFor: string | null;
};

function ChooseStudents({ values, set }: StepRenderProps<GradingValues, null>) {
  const t = useT();
  const q = useGradingReadiness(values.teamId as Id<"team"> | null);
  const students = q.data?.students;
  useEffect(() => {
    if (!students) return;
    if (values.pickedFor !== values.teamId) {
      set("pickedFor", values.teamId);
      set("enrollmentIds", preselectedIds(students));
    } else {
      const kept = pruneSelection(values.enrollmentIds, students);
      if (kept.length !== values.enrollmentIds.length) set("enrollmentIds", kept);
    }
  }, [students, values.teamId, values.pickedFor, values.enrollmentIds, set]);
  const ready = eligibleStudents(students ?? []);
  return (
    <PageState error={q.error} isPending={q.isPending} onRetry={() => void q.refetch()} rows={3}>
      {ready.length === 0 ? (
        <p className="type-small text-muted">{t("console.gradings.noneReadyPlan")}</p>
      ) : (
        <ul className="space-y-2">
          {ready.map((s) => (
            <li key={s.enrollmentId}>
              <Checkbox
                isSelected={values.enrollmentIds.includes(s.enrollmentId)}
                onChange={(on) =>
                  set("enrollmentIds", toggleId(values.enrollmentIds, s.enrollmentId, on))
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
  );
}

export function GradingCreateRoute() {
  const t = useT();
  const { graded } = useGradedTeams();
  const create = useCreateGrading();
  const update = useUpdateGrading();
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
          enrollmentIds: [],
          pickedFor: null,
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
          {
            id: "students",
            title: t("console.gradings.chooseStudents"),
            description: t("console.gradings.chooseStudentsWhy"),
            render: (p) => <ChooseStudents {...p} />,
            summarize: (v) => [
              {
                label: t("console.gradings.col.students"),
                value: t("console.gradings.chosenCount", { count: v.enrollmentIds.length }),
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
        if (v.enrollmentIds.length > 0) {
          try {
            await update.mutateAsync({
              id: d.session.id,
              version: d.session.version,
              add: v.enrollmentIds as Id<"enrollment">[],
            });
            notify.success(t("console.gradings.enteredToast", { count: v.enrollmentIds.length }));
          } catch (e) {
            // The grading exists; the record opens so the coach can add students there.
            notify.apiError(e);
          }
        }
        return { to: `/development/gradings/${d.session.id}` };
      }}
    />
  );
}
