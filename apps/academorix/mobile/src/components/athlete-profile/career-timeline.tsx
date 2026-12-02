import { useAthleteTimeline } from "@academorix/api/react";
import type { Id, TimelineEntry } from "@academorix/domain";
import { Skeleton } from "heroui-native";
import { Timeline } from "heroui-native-pro";
import { CloudOff } from "lucide-react-native";
import { Text, View } from "react-native";

import { SpeedBar } from "@/src/components/brand/speed-bar";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { shortDate } from "@/src/functions/format.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Career timeline (§12.1), newest first, on Pro `Timeline`. Brand treatment: a hairline rail with
 * the speed bar (12° lean, mark colour) on the latest entry and a leaning tick on the rest; dates
 * are upright data numerals, titles upright Barlow — italics stay display-only.
 */
export function CareerTimeline({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const q = useAthleteTimeline(athleteId);
  const online = useIsOnline();
  // No data yet and it failed (or is paused offline): say so, never "no history yet".
  const failed = q.data === undefined && (q.isError || !online || q.fetchStatus === "paused");
  const copy = ERROR_COPY[errorKind(q.error, online)];
  return (
    <Section title={t("mobile.athleteProfile.career.title")} pictogram="next">
      {failed ? (
        <Card>
          <Empty
            compact
            testID="player.career.error"
            icon={CloudOff}
            title={t("mobile.family.state.careerFailed")}
            description={t(copy.descriptionKey)}
            {...(copy.action === "retry"
              ? {
                  actionLabel: t("mobile.queryState.retry"),
                  actionTestID: "player.career.retry",
                  onAction: () => void q.refetch(),
                }
              : {})}
          />
        </Card>
      ) : q.data === undefined ? (
        <Skeleton className="h-32 w-full rounded-md" />
      ) : !q.data.length ? (
        <Card>
          <Empty
            compact
            pictogram="next"
            title={t("mobile.athleteProfile.career.empty")}
            description={t("mobile.family.state.careerEmptyBody")}
          />
        </Card>
      ) : (
        <Card className="py-3">
          <Timeline accessibilityRole="list" density="compact" animation="disable-all">
            {q.data.map((e, i) => (
              <Row key={e.id} entry={e} latest={i === 0} />
            ))}
          </Timeline>
        </Card>
      )}
    </Section>
  );
}

function Row({ entry, latest }: { entry: TimelineEntry; latest: boolean }) {
  const { t } = useI18n();
  const date = shortDate(entry.on);
  return (
    <Timeline.Item
      accessible
      accessibilityLabel={`${date}. ${entry.title}${entry.detail ? `. ${entry.detail}` : ""}`}
    >
      <Timeline.Rail>
        {/* Brand marker, not Pro's dot: the speed bar on the latest entry, a leaning tick on the rest. */}
        <Timeline.Marker className="border-0 bg-transparent">
          {latest ? (
            <SpeedBar width={6} height={14} />
          ) : (
            <View className="h-2.5 w-1.5 bg-muted" style={{ transform: [{ skewX: "-12deg" }] }} />
          )}
        </Timeline.Marker>
        <Timeline.Connector />
      </Timeline.Rail>
      <Timeline.Content className="gap-0.5">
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
        <Timeline.Title className="font-body-semibold text-base text-foreground">
          {entry.title}
        </Timeline.Title>
        {entry.detail ? (
          <Timeline.Description className="font-body text-sm text-muted">
            {entry.detail}
          </Timeline.Description>
        ) : null}
      </Timeline.Content>
    </Timeline.Item>
  );
}
