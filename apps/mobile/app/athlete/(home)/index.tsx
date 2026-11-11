import type { EventQuery } from "@academorix/api";
import { useAnnouncements, useAthlete, useEvents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { useMemo } from "react";
import { Text, View } from "react-native";

import { CommunityStrip } from "@/components/community/home-strip";
import { FirstRunChecklist } from "@/components/onboarding/first-run-checklist";
import { TeamCard } from "@/components/athlete/team-card";
import { AcademyHeader } from "@/components/brand/academy-header";
import { Pictogram } from "@/components/brand/pictogram";
import { AnnouncementPreview } from "@/components/family/announcement-preview";
import { MatchDayCard } from "@/components/family/match-day-card";
import { NextUp } from "@/components/family/next-up";
import { TwoColumn } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { AttendancePanel } from "@/components/shared/attendance-panel";
import { MyRoleSection } from "@/components/studio/my-role-section";
import { useSignedIn } from "@/lib/session";
import { primarySportKey, sportTheme } from "@/lib/sport-theme";
import { useI18n } from "@/lib/i18n";

const DAY = 86_400_000;

/** A1 — the athlete's (teen's) home: what's next (with self-RSVP), their team, attendance, news. */
export default function AthleteHome() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  if (!me.athleteId)
    return (
      <Empty
        pictogram="athlete"
        title={t("mobile.athlete.noProfile.title")}
        description={t("mobile.athlete.noProfile.description")}
      />
    );
  return <AthleteHomeBody athleteId={me.athleteId} firstName={me.user.firstName} />;
}

function AthleteHomeBody({
  athleteId,
  firstName,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
}) {
  const { t } = useI18n();
  const athlete = useAthlete(athleteId);
  const news = useAnnouncements();
  const day = new Date().toDateString();
  const query = useMemo<EventQuery>(() => {
    const start = new Date(day).getTime();
    return {
      view: "athlete",
      from: new Date(start).toISOString(),
      to: new Date(start + 15 * DAY).toISOString(),
    };
  }, [day]);
  const events = useEvents(query);

  const next = useMemo(
    () =>
      [...(events.data ?? [])]
        .filter(
          (e) => e.event.status !== "cancelled" && new Date(e.event.endsAt).getTime() >= Date.now(),
        )
        .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))[0],
    [events.data],
  );
  const announcement = news.data?.[0];

  return (
    <QueryState query={athlete}>
      {(a) => (
        <Screen
          onRefresh={() => Promise.all([athlete.refetch(), events.refetch(), news.refetch()])}
        >
          <AcademyHeader title={t("mobile.athlete.home.greeting", { name: firstName })} />
          <FirstRunChecklist />
          <CommunityStrip />

          {/* Tablets (width ≥ 600): next up + teams at the start, role, attendance and news at
              the end (mirrored in Arabic). Phones: the two groups stack in this exact order, as before. */}
          <TwoColumn
            start={
              <>
                <Section
                  title={t("mobile.athlete.home.nextUp")}
                  pictogram="session"
                  action={t("mobile.athlete.home.schedule")}
                  onAction={() => router.push("/athlete/schedule")}
                >
                  {next ? (
                    <>
                      <MatchDayCard summary={next} />
                      <NextUp
                        summary={next}
                        mode="athlete"
                        selfAthleteId={athleteId}
                        emphasis="primary"
                      />
                    </>
                  ) : (
                    <Card className="flex-row items-center gap-3">
                      <CalendarCheckIcon />
                      <Text className="flex-1 font-body text-sm text-muted">
                        {events.isLoading
                          ? t("mobile.athlete.home.loading")
                          : t("mobile.athlete.home.emptyWindow", {
                              title: sportTheme(t, primarySportKey(a.enrollments)).empty.schedule
                                .title,
                            })}
                      </Text>
                    </Card>
                  )}
                </Section>

                {a.enrollments.length > 0 ? (
                  <Section
                    title={
                      a.enrollments.length > 1
                        ? t("mobile.athlete.home.yourTeams")
                        : t("mobile.athlete.home.yourSquad", {
                            squad: sportTheme(
                              t,
                              primarySportKey(a.enrollments),
                            ).terms.squad.toLocaleLowerCase(),
                          })
                    }
                    pictogram={sportTheme(t, primarySportKey(a.enrollments)).pictogram}
                  >
                    {a.enrollments.map((e) => (
                      <TeamCard
                        key={e.id}
                        team={e.team}
                        squadRole={e.squadRole}
                        jerseyNumber={e.jerseyNumber}
                      />
                    ))}
                  </Section>
                ) : null}
              </>
            }
            end={
              <>
                <MyRoleSection />

                <AttendancePanel rate={a.attendanceRate} recent={a.recent} />

                {announcement ? (
                  <Section
                    title={t("mobile.athlete.home.news")}
                    pictogram="message"
                    action={t("mobile.athlete.home.seeAll")}
                    onAction={() => router.push("/announcements")}
                  >
                    <AnnouncementPreview announcement={announcement} />
                  </Section>
                ) : null}
              </>
            }
          />
        </Screen>
      )}
    </QueryState>
  );
}

function CalendarCheckIcon() {
  return (
    <View className="size-10 items-center justify-center rounded-md bg-surface-secondary">
      <Pictogram name="schedule" size={24} color="muted" />
    </View>
  );
}
