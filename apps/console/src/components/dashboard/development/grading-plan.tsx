import { notify } from "@/components/platform";
import { useCreateGrading } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useMemo } from "react";

import { useT } from "@/lib/i18n";

import { academyToday } from "../datetime";
import { CreateFlow, defineCreateFlow } from "../flows";
import { useGradedTeams } from "./grading-kit";

/*
 * Plan a grading (view 2 of 3): /development/gradings/new, a drawer flow with its own submit.
 * It ends on the new grading's record; choosing students happens there, not here.
 */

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
