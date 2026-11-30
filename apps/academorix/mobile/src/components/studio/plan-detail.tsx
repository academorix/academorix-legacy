import type { StudioPlanView } from "@academorix/api";
import { useStudioPlan } from "@academorix/api/react";
import { blockStarts, planTotals, type Id, type IntensityLevel } from "@academorix/domain";
import { ClipboardList } from "lucide-react-native";
import { Text, View } from "react-native";

import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { DataNum, Heading } from "@/src/components/ui/typography";
import { INTENSITY_KEY, PLAN_PHASE_KEY } from "@/src/functions/domain-labels.function";
import { Empty } from "@/src/components/ui/empty";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

/**
 * A session plan on the touchline: blocks with start times, minutes and intensity. Rendered by
 * the `/studio/plan/[id]` route and by the coach Plans detail pane on tablets.
 */
export function PlanDetailBody({ plan: p }: { plan: StudioPlanView }) {
  const { t: tr } = useI18n();
  const t = planTotals(p);
  const starts = blockStarts(p.blocks);
  return (
    <>
      <Card className="gap-1">
        <DataNum className="text-3xl">{tr("mobile.studio.plan.minutes", { n: t.minutes })}</DataNum>
        <Text className="font-body text-sm text-muted">
          {tr("mobile.studio.plan.summary", { blocks: p.blocks.length, avg: t.avgIntensity })}
          {p.session
            ? ` · ${tr("mobile.studio.plan.session", { minutes: p.session.minutes })}`
            : ""}
        </Text>
        {p.objectives ? (
          <Text className="mt-2 font-body text-foreground">{memberText(p.objectives)}</Text>
        ) : null}
      </Card>
      {p.blocks.length === 0 ? (
        <Empty
          compact
          testID="studio.plan.empty"
          icon={ClipboardList}
          title={tr("mobile.studio.state.planEmptyTitle")}
          description={tr("mobile.studio.state.planEmptyBody")}
        />
      ) : null}
      {p.blocks.map((b, i) => (
        <Card key={b.id} className="flex-row gap-3">
          <Text
            className="w-12 font-body-semibold text-muted"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {clock(starts[i]!)}
          </Text>
          <View className="flex-1 gap-0.5">
            <Heading className="text-base">{memberText(b.title)}</Heading>
            <Text className="font-body text-sm text-muted">
              {tr("mobile.studio.plan.blockMeta", {
                phase: tr(PLAN_PHASE_KEY[b.phase]),
                minutes: b.durationMin,
                intensity: tr(INTENSITY_KEY[b.intensity as IntensityLevel]),
              })}
            </Text>
            {b.notes ? (
              <Text className="font-body text-sm text-foreground">{memberText(b.notes)}</Text>
            ) : null}
          </View>
        </Card>
      ))}
    </>
  );
}

/** A self-loading session plan for a tablet detail pane (no route, its own scroll view). */
export function PlanDetailPane({ id }: { id: Id<"sessionPlan"> }) {
  const q = useStudioPlan(id);
  const { t } = useI18n();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.plan")}>
      {(p) => (
        <Screen onRefresh={() => q.refetch()}>
          <Heading className="text-2xl">{p.title}</Heading>
          <PlanDetailBody plan={p} />
        </Screen>
      )}
    </QueryState>
  );
}
