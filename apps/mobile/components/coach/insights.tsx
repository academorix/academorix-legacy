import type { CoachAtRiskAthlete } from "@academorix/api";
import type { CoachWorkload } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/** C1 — this week's planned sessions, hours and athlete places against the 4-week average. */
export function WorkloadCard({ workload }: { workload: CoachWorkload }) {
  const { t } = useI18n();
  const { week, average, overLimit, limitHours } = workload;
  const cells = [
    { value: week.sessions, avg: average.sessions, label: t("mobile.coach.insights.sessions") },
    { value: week.hours, avg: average.hours, label: t("mobile.coach.insights.hours") },
    { value: week.athletes, avg: average.athletes, label: t("mobile.coach.insights.athletes") },
  ];
  return (
    <Section title={t("mobile.coach.insights.workloadTitle")} pictogram="schedule">
      <Card className="gap-3">
        <View className="flex-row gap-3">
          {cells.map((c) => (
            <View
              key={c.label}
              accessible
              accessibilityLabel={t("mobile.coach.insights.cellA11y", {
                value: c.value,
                label: c.label,
                avg: c.avg,
              })}
              className="flex-1 gap-1"
            >
              <DataNum className="text-2xl leading-8">{c.value}</DataNum>
              <Text className="font-body text-xs text-muted">{c.label}</Text>
              <Text className="font-body text-xs text-muted">
                {t("mobile.coach.insights.average", { avg: c.avg })}
              </Text>
            </View>
          ))}
        </View>
        {overLimit ? (
          <Pill
            tone="warning"
            label={t("mobile.coach.insights.overLimit", { hours: limitHours })}
          />
        ) : null}
      </Card>
    </Section>
  );
}

/** C3 — athletes who missed 2 of their last 3 sessions; a tap opens the player. */
export function AtRiskList({ athletes }: { athletes: readonly CoachAtRiskAthlete[] }) {
  const { t } = useI18n();
  if (athletes.length === 0) return null;
  return (
    <Section title={t("mobile.coach.insights.atRiskTitle")} pictogram="attendance">
      <View className="gap-2">
        {athletes.map((r) => {
          const name = `${r.athlete.firstName} ${r.athlete.lastName}`.trim();
          const missed = t("mobile.coach.insights.missed", { missed: r.missed, of: r.of });
          const last = r.lastAttendedAt
            ? t("mobile.coach.insights.lastAttended", { when: dayLabel(r.lastAttendedAt) })
            : null;
          return (
            <PressableFeedback
              key={r.athlete.id}
              testID={`today.atRisk.${r.athlete.id}`}
              accessibilityRole="button"
              accessibilityLabel={[name, r.team.name, missed, last].filter(Boolean).join(", ")}
              onPress={() =>
                router.push({ pathname: "/players/[id]", params: { id: r.athlete.id } })
              }
              className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-3"
            >
              <Avatar
                role="athlete"
                firstName={r.athlete.firstName}
                lastName={r.athlete.lastName}
                photoUrl={r.athlete.photoUrl}
                seed={r.athlete.id}
                size="sm"
              />
              <View className="flex-1 gap-0.5">
                <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
                  {name}
                </Text>
                <Text numberOfLines={1} className="font-body text-xs text-muted">
                  {[r.team.name, last].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Pill tone="warning" label={missed} />
              <Icon as={ChevronRight} mirror size={18} color="muted" />
            </PressableFeedback>
          );
        })}
      </View>
    </Section>
  );
}
