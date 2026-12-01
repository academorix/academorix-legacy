import type { AthleteDetail } from "@academorix/api";
import { View } from "react-native";

import { RecentList } from "@/src/components/athlete/recent-list";
import { ProgrammeTag } from "@/src/components/brand/programme-tag";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { useT } from "@/src/components/i18n/i18n";

import { FootbarCard } from "@/src/components/wearables/footbar-card";
import { DevelopmentCard, FixturesCard } from "@/src/components/development/development-card";

import { AttendancePanel } from "./attendance-panel";
import { EnrollmentCard } from "@/src/components/player-card/enrollment-card";

/**
 * One athlete's progress (athlete Progress tab, and per child on the family Progress tab): a
 * sport-driven player card per enrollment (`PlayerCard`, from `SportConfig.card`) under its
 * programme tag, the Footbar link, development and fixtures teasers (programme stripe), attendance
 * (ring and count fill once) and the recent record. Blocks arrive in order (`Rise`), starting at
 * `firstIndex` so a screen with a poster above keeps one running order. The cards that hide
 * themselves (module off, nothing to show) rise by themselves, so no empty block leaves a gap.
 */
export function AthleteProgress({
  detail,
  showRecent = true,
  firstIndex = 0,
}: {
  detail: AthleteDetail;
  showRecent?: boolean;
  firstIndex?: number;
}) {
  const t = useT();
  const a = detail;
  const programme = a.enrollments[0]?.sportKey ?? null;
  let n = firstIndex;
  return (
    <View className="gap-6">
      {a.enrollments.length === 0 ? (
        <Rise index={n++}>
          <Empty
            illustration="team-pennant"
            title={t("mobile.athleteProgress.empty.title")}
            description={t("mobile.athleteProgress.empty.description")}
          />
        </Rise>
      ) : (
        a.enrollments.map((e) => (
          // oxlint-disable-next-line react/immutability -- a render-local counter for the staggered entrance order; nothing reads it after this render
          <Rise key={e.id} index={n++} className="gap-3">
            <ProgrammeTag sportKey={e.sportKey} />
            <EnrollmentCard detail={a} enrollment={e} />
          </Rise>
        ))
      )}

      {a.enrollments.length > 0 ? (
        <FootbarCard athleteId={a.athlete.id} programme={programme} index={n++} />
      ) : null}

      {a.enrollments.length > 0 ? (
        <DevelopmentCard athleteId={a.athlete.id} programme={programme} index={n++} />
      ) : null}
      {a.enrollments.length > 0 ? (
        <FixturesCard teamIds={a.enrollments.map((e) => e.teamId)} index={n++} />
      ) : null}

      <Rise index={n++}>
        <AttendancePanel rate={a.attendanceRate} recent={a.recent} programme={programme} />
      </Rise>

      {showRecent && a.recent.length > 0 ? (
        <Rise index={n++}>
          <Section title={t("mobile.athleteProgress.recent")} pictogram="attendance">
            <RecentList items={a.recent} />
          </Section>
        </Rise>
      ) : null}
    </View>
  );
}
