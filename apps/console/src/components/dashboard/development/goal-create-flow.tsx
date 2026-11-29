import type { GoalOptions } from "@academorix/api";
import { notify } from "@/components/platform";
import { useCreateGoal, useGoalOptions } from "@academorix/api/react";
import {
  EMPTY_TARGET,
  GOAL_TYPES,
  normalizeTarget,
  validateGoalDraft,
  type CommitmentKind,
  type GoalTarget,
  type GoalType,
  type Id,
  type IsoDate,
} from "@academorix/domain";
import { useMemo } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";

import type { FieldValue } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { fieldHelp } from "../help/registry";
import { academyToday } from "../datetime";

/*
 * New goal — a CreateFlow stacked over the athlete drawer: type → target (from the athlete's
 * `GoalOptions`: card attributes with their current level, test metrics with the latest
 * result, commitments) → due date. Coaches create goals `active` (the server decides; the
 * options say `startsAs`). Validation is the domain's `validateGoalDraft`, worded from the
 * catalog.
 */

interface GoalFlowValues {
  [k: string]: FieldValue;
  type: string | null;
  attribute: string | null;
  metricKey: string | null;
  commitment: string | null;
  target: number | null;
  title: string;
  description: string;
  dueDate: string | null;
}

/** Domain error key → the flow's field. */
type ErrorField = "title" | "dueDate" | "attribute" | "metricKey" | "commitment" | "target";
const FIELD_OF: Readonly<Record<string, ErrorField>> = {
  title: "title", // i18n-ignore: field key
  dueDate: "dueDate",
  "target.attribute": "attribute",
  "target.metricKey": "metricKey",
  "target.commitment": "commitment",
  "target.target": "target",
};

/** The flat target from the flow values, baseline taken from the athlete's options. */
function targetOf(v: GoalFlowValues, o: GoalOptions): GoalTarget {
  const type = (v.type ?? "milestone") as GoalType;
  const attr = o.attributes.find((a) => a.key === v.attribute);
  const metric = o.metrics.find((m) => m.key === v.metricKey);
  return normalizeTarget(type, {
    ...EMPTY_TARGET,
    attribute: v.attribute,
    metricKey: v.metricKey,
    unit: metric?.unit ?? null,
    direction: metric?.direction ?? "higher",
    commitment: (v.commitment as CommitmentKind | null) ?? null,
    baseline:
      type === "skill"
        ? (attr?.current ?? null)
        : type === "performance"
          ? (metric?.latest ?? null)
          : null,
    target: v.target,
  });
}

const todayIso = () => academyToday() as IsoDate;

function useGoalFlow() {
  const t = useT();
  const { format } = useI18n();
  return useMemo(() => {
    const errorsFor = (v: GoalFlowValues, o: GoalOptions, keys: readonly string[]) => {
      const raw = validateGoalDraft(
        {
          type: (v.type ?? "milestone") as GoalType,
          sport: o.sport,
          title: v.title,
          description: v.description || null,
          target: targetOf(v, o),
          dueDate: (v.dueDate ?? "") as IsoDate,
        },
        todayIso(),
      );
      const out: Record<string, string> = {};
      for (const [k, _message] of Object.entries(raw)) {
        const field = FIELD_OF[k];
        if (field && keys.includes(field)) out[field] = t(`console.goals.create.error.${field}`);
      }
      return out;
    };
    const current = (n: number | null) =>
      n === null ? "" : ` · ${t("console.goals.create.now", { value: format.number(n) })}`;

    return defineCreateFlow<GoalFlowValues, GoalOptions>({
      id: "m11.goal",
      resource: "goals",
      tier: "drawer",
      module: "M11",
      title: t("console.goals.create.title"),
      submitLabel: t("console.goals.create.submit"),
      review: false,
      initialValues: (o) => ({
        type: null,
        attribute: null,
        metricKey: null,
        commitment: null,
        target: null,
        title: "",
        description: "",
        dueDate: o.defaultDueDate,
      }),
      steps: [
        {
          id: "type",
          title: t("console.goals.create.step.type"),
          description: t("console.goals.create.step.typeHint"),
          fields: () => [
            {
              name: "type",
              label: t("console.goals.create.type"),
              kind: "select",
              required: true,
              wide: true,
              options: GOAL_TYPES.map((g) => ({
                id: g,
                label: `${t(`console.goals.type.${g}`)} — ${t(`console.goals.typeHint.${g}`)}`,
              })),
            },
          ],
        },
        {
          id: "target",
          title: t("console.goals.create.step.target"),
          fields: (o) => [
            {
              name: "attribute",
              label: t("console.goals.create.attribute"),
              kind: "select",
              required: true,
              options: o.attributes.map((a) => ({
                id: a.key,
                label: `${a.label}${current(a.current)}`,
              })),
              hidden: (v) => v.type !== "skill",
            },
            {
              name: "metricKey",
              help: fieldHelp("newGoal", "metric"),
              label: t("console.goals.create.metric"),
              kind: "select",
              required: true,
              options: o.metrics.map((m) => ({
                id: m.key,
                label: `${m.label} (${m.unit})${current(m.latest)}`,
              })),
              hidden: (v) => v.type !== "performance",
            },
            {
              name: "commitment",
              help: fieldHelp("newGoal", "commitment"),
              label: t("console.goals.create.commitment"),
              kind: "select",
              required: true,
              options: o.commitments.map((c) => ({
                id: c,
                label: t(`console.goals.commitment.${c}`),
              })),
              hidden: (v) => v.type !== "commitment",
            },
            {
              name: "target",
              help: fieldHelp("newGoal", "target"),
              label: t("console.goals.create.target"),
              description: t("console.goals.create.targetHint"),
              kind: "number",
              required: true,
              hidden: (v) => v.type === "milestone" || v.type === null,
            },
            {
              name: "title",
              label: t("console.goals.create.goalTitle"),
              placeholder: t("console.goals.create.goalTitlePlaceholder"),
              kind: "text",
              required: true,
              wide: true,
            },
            {
              name: "description",
              label: t("console.goals.create.description"),
              kind: "textarea",
              wide: true,
            },
          ],
          validate: (v, o) =>
            errorsFor(v, o, ["attribute", "metricKey", "commitment", "target", "title"]),
        },
        {
          id: "due",
          title: t("console.goals.create.step.due"),
          description: t("console.goals.create.step.dueHint"),
          fields: () => [
            {
              name: "dueDate",
              help: fieldHelp("newGoal", "dueDate"),
              label: t("console.goals.create.dueDate"),
              kind: "date",
              required: true,
            },
          ],
          validate: (v, o) => errorsFor(v, o, ["dueDate"]),
        },
      ],
    });
  }, [t, format]);
}

/**
 * Mount inside the athlete drawer; open with `useStackedOverlay().setIsOpen("goal-create",
 * true)` (bump `session` to start fresh).
 */
export function GoalCreateFlow({
  athleteId,
  athleteName,
  session,
}: {
  athleteId: Id<"athlete">;
  athleteName: string;
  session: number;
}) {
  const t = useT();
  const options = useGoalOptions(athleteId);
  const create = useCreateGoal();
  const flow = useGoalFlow();
  const o = options.data;
  return (
    <CreateFlow
      key={session}
      data={o}
      draftScope={athleteId}
      flow={flow}
      mode={{ kind: "stacked", id: "goal-create" }}
      subtitle={<bdi dir="auto">{athleteName}</bdi>}
      onSubmit={async (v, { idempotencyKey }) => {
        if (!o) return;
        const goal = await create.mutateAsync({
          idempotencyKey,
          athleteId,
          teamId: o.teamId,
          type: v.type as GoalType,
          title: v.title.trim(),
          description: v.description.trim() || null,
          target: targetOf(v, o),
          dueDate: v.dueDate as IsoDate,
        });
        notify.success(
          goal.status === "proposed"
            ? t("console.goals.toast.proposed", { title: goal.title })
            : t("console.goals.toast.created", { title: goal.title }),
        );
      }}
    />
  );
}
