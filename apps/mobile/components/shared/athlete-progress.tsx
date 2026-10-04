import type { AthleteDetail } from "@academorix/api";
import { View } from "react-native";

import { RecentList } from "@/components/athlete/recent-list";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { Empty } from "@/components/ui/empty";
import { Section } from "@/components/ui/section";
import { useT } from "@/lib/i18n";

import { FootbarCard } from "@/components/wearables/footbar-card";
import { DevelopmentCard, FixturesCard } from "@/components/development/development-card";

import { AttendancePanel } from "./attendance-panel";
import { EnrollmentCard } from "@/components/player-card/enrollment-card";

/**
 * One athlete's progress (athlete Progress tab, and per child on the family Progress tab):
 * a sport-driven player card per enrollment (`PlayerCard`, from `SportConfig.card`) under its
 * programme tag, attendance, recent record.
 */
export function AthleteProgress({
  detail,
  showRecent = true,
}: {
  detail: AthleteDetail;
  showRecent?: boolean;
}) {
  const t = useT();
  const a = detail;
  return (
    <View className="gap-6">
      {a.enrollments.length === 0 ? (
        <Empty
          illustration="team-pennant"
          title={t("mobile.athleteProgress.empty.title")}
          description={t("mobile.athleteProgress.empty.description")}
        />
      ) : (
        a.enrollments.map((e) => (
          <View key={e.id} className="gap-3">
            <ProgrammeTag sportKey={e.sportKey} />
            <EnrollmentCard detail={a} enrollment={e} />
          </View>
        ))
      )}

      {a.enrollments.length > 0 ? <FootbarCard athleteId={a.athlete.id} /> : null}

      {a.enrollments.length > 0 ? <DevelopmentCard athleteId={a.athlete.id} /> : null}
      {a.enrollments.length > 0 ? (
        <FixturesCard teamIds={a.enrollments.map((e) => e.teamId)} />
      ) : null}

      <AttendancePanel rate={a.attendanceRate} recent={a.recent} />

      {showRecent && a.recent.length > 0 ? (
        <Section title={t("mobile.athleteProgress.recent")} pictogram="attendance">
          <RecentList items={a.recent} />
        </Section>
      ) : null}
    </View>
  );
}
