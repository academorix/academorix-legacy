import {
  formatSendOff,
  formatSwimSet,
  sequenceSeconds,
  swimTotals,
  techniqueName,
  type SwimPlan,
  type TechniqueSequence,
} from "@academorix/domain";
import { Text, View } from "react-native";

import { Card } from "@/src/components/ui/section";
import { DataNum, Heading } from "@/src/components/ui/typography";
import { Empty } from "@/src/components/ui/empty";
import { formatNumber } from "@/src/functions/format.function";
import { SWIM_ZONE_KEY } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";

/** A swim session as the set builder wrote it; the athlete's lane send-offs when known. */
export function SwimSetView({ plan, laneName }: { plan: SwimPlan; laneName?: string | null }) {
  const { t: tr } = useI18n();
  const lane = laneName ? plan.lanes.find((l) => l.name === laneName) : undefined;
  const offset = lane?.intervalOffsetSec ?? 0;
  const t = swimTotals(plan, offset);
  return (
    <View className="gap-3">
      <Card className="flex-row items-end justify-between gap-3">
        <View>
          <DataNum className="text-3xl">
            {tr("mobile.studio.sets.metres", { n: formatNumber(t.distance) })}
          </DataNum>
          <Text className="font-body text-sm text-muted">
            ≈ {formatSendOff(t.seconds)} ·{" "}
            {tr("mobile.studio.sets.pool", { n: formatNumber(plan.poolLength) })}
            {lane ? ` · ${lane.name}` : ""}
          </Text>
        </View>
      </Card>
      {plan.blocks.map((b) => (
        <Card key={b.id} className="gap-2">
          <Heading className="text-base">
            {b.title}
            {b.rounds > 1 ? ` · ${b.rounds}×` : ""}
          </Heading>
          {b.sets.map((s) => (
            <View key={s.id} className="flex-row items-center justify-between gap-2">
              <Text
                className="flex-1 font-body-semibold text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {formatSwimSet(s, offset)}
              </Text>
              <Text className="font-body text-xs text-muted">{tr(SWIM_ZONE_KEY[s.zone])}</Text>
            </View>
          ))}
          {!b.sets.length ? (
            <Empty compact pictogram="session" title={tr("mobile.empty.sets")} />
          ) : null}
        </Card>
      ))}
    </View>
  );
}

/** A technique sequence, step by step. */
export function SequenceView({ sequence }: { sequence: TechniqueSequence }) {
  const { t: tr } = useI18n();
  return (
    <Card className="gap-2">
      <Heading className="text-base">{sequence.title}</Heading>
      <Text className="font-body text-sm text-muted">
        {tr("mobile.studio.sets.onePass", { time: formatSendOff(sequenceSeconds(sequence)) })}
        {sequence.beltLevel
          ? ` · ${tr("mobile.studio.sets.fromBelt", { belt: sequence.beltLevel })}`
          : ""}
      </Text>
      {sequence.steps.map((s, i) => (
        <View key={s.id} className="flex-row gap-2">
          <Text className="w-6 font-body text-muted">{i + 1}.</Text>
          <View className="flex-1">
            <Text className="font-body-semibold text-foreground">
              {techniqueName(s.technique)}
              {s.side ? ` · ${s.side}` : ""} · {s.durationSec ? `${s.durationSec}s` : `${s.reps}×`}
            </Text>
            {s.cue ? <Text className="font-body text-sm text-muted">{s.cue}</Text> : null}
          </View>
        </View>
      ))}
    </Card>
  );
}
