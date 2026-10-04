import { useAthleteTimeline } from "@academorix/api/react";
import type { Id, TimelineEntry } from "@academorix/domain";
import { Skeleton } from "heroui-native";
import { Text, View } from "react-native";

import { SpeedBar } from "@/components/brand/speed-bar";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * Career timeline (§12.1), newest first. Brand treatment: a hairline rail with the speed bar
 * (12° lean, mark colour) on the latest entry and a leaning tick on the rest; dates are upright
 * data numerals, titles upright Barlow — italics stay display-only.
 */
export function CareerTimeline({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const q = useAthleteTimeline(athleteId);
  return (
    <Section title={t("mobile.athleteProfile.career.title")} pictogram="next">
      {q.isLoading ? (
        <Skeleton className="h-32 w-full rounded-md" />
      ) : !q.data?.length ? (
        <Card>
          <Text className="font-body text-sm text-muted">
            {t("mobile.athleteProfile.career.empty")}
          </Text>
        </Card>
      ) : (
        <Card className="gap-0 py-2">
          {q.data.map((e, i) => (
            <Row key={e.id} entry={e} first={i === 0} last={i === q.data!.length - 1} />
          ))}
        </Card>
      )}
    </Section>
  );
}

function Row({ entry, first, last }: { entry: TimelineEntry; first: boolean; last: boolean }) {
  const { t } = useI18n();
  const date = shortDate(entry.on);
  return (
    <View
      accessible
      accessibilityLabel={`${date}. ${entry.title}${entry.detail ? `. ${entry.detail}` : ""}`}
      className="flex-row gap-3"
    >
      <View className="w-4 items-center">
        <View className={`w-px flex-1 ${first ? "bg-transparent" : "bg-border"}`} />
        {first ? (
          <SpeedBar width={6} height={14} />
        ) : (
          <View className="h-2.5 w-1.5 bg-muted" style={{ transform: [{ skewX: "-12deg" }] }} />
        )}
        <View className={`w-px flex-1 ${last ? "bg-transparent" : "bg-border"}`} />
      </View>
      <View className="flex-1 gap-0.5 py-2.5">
        <View className="flex-row items-center gap-2">
          <Text
            className="font-body-semibold text-xs uppercase tracking-wider text-muted"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {date}
          </Text>
          {entry.kind === "transfer_pending" ? (
            <Pill label={t("mobile.athleteProfile.career.pending")} tone="warning" />
          ) : null}
        </View>
        <Text className="font-body-semibold text-base text-foreground">{entry.title}</Text>
        {entry.detail ? <Text className="font-body text-sm text-muted">{entry.detail}</Text> : null}
      </View>
    </View>
  );
}
