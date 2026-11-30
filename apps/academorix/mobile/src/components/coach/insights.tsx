import type { CoachAtRiskAthlete } from "@academorix/api";
import type { CoachWorkload } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { StatTile } from "@/src/components/ui/stat-tile";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { dayLabel } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/** C1 — this week's planned sessions, hours and athlete places against the 4-week average. */
export function WorkloadCard({ workload }: { workload: CoachWorkload }) {
  const { t } = useI18n();
  const { week, average, overLimit, limitHours } = workload;
  const cells = [
    {
      value: week.sessions,
      avg: average.sessions,
      whole: true,
      label: t("mobile.coach.insights.sessions"),
    },
    // Hours carry a decimal (7.5): a counting number would round it, so it is shown as it is.
    {
      value: week.hours,
      avg: average.hours,
      whole: false,
      label: t("mobile.coach.insights.hours"),
    },
    {
      value: week.athletes,
      avg: average.athletes,
      whole: true,
      label: t("mobile.coach.insights.athletes"),
    },
  ];
  return (
    <Section title={t("mobile.coach.insights.workloadTitle")} pictogram="schedule">
      <Card className="gap-3">
        <View className="flex-row gap-3">
          {cells.map((c) => {
            const shared = {
              framed: false,
              a11yLabel: t("mobile.coach.insights.cellA11y", {
                value: c.value,
                label: c.label,
                avg: c.avg,
              }),
              className: "gap-1",
              valueClassName: "text-2xl leading-8",
              label: c.label,
              note: t("mobile.coach.insights.average", { avg: c.avg }),
            };
            return c.whole ? (
              <StatTile key={c.label} value={c.value} count {...shared} />
            ) : (
              <StatTile key={c.label} value={String(c.value)} {...shared} />
            );
          })}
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
      <View className="gap-3">
        {athletes.map((r) => {
          const name = `${r.athlete.firstName} ${r.athlete.lastName}`.trim();
          const missed = t("mobile.coach.insights.missed", { missed: r.missed, of: r.of });
          const last = r.lastAttendedAt
            ? t("mobile.coach.insights.lastAttended", { when: dayLabel(r.lastAttendedAt) })
            : null;
          return (
            <StripeRow
              key={r.athlete.id}
              testID={`today.atRisk.${r.athlete.id}`}
              programme={programmeOf(r.team.sportKey)}
              title={name}
              subtitle={[r.team.name, last].filter(Boolean).join(" · ")}
              accessibilityLabel={[name, r.team.name, missed, last].filter(Boolean).join(", ")}
              onPress={() =>
                router.push({ pathname: "/players/[id]", params: { id: r.athlete.id } })
              }
              leading={
                <Face
                  kind="athlete"
                  size="sm"
                  firstName={r.athlete.firstName}
                  lastName={r.athlete.lastName}
                  photoUrl={r.athlete.photoUrl}
                  seed={r.athlete.id}
                  sportKey={r.team.sportKey}
                />
              }
              trailing={
                <View className="flex-row items-center gap-2">
                  <Pill tone="warning" label={missed} />
                  <Icon as={ChevronRight} mirror size={18} color="muted" />
                </View>
              }
            />
          );
        })}
      </View>
    </Section>
  );
}
