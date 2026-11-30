import type { RosterEntry, TeamDetail } from "@academorix/api";
import { useTeam } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { TeamPoster, TeamVenue } from "@/src/components/athlete-profile/team-poster";
import { CapacityBar } from "@/src/components/coach/capacity-bar";
import { COACH_ROLE_KEY, SQUAD_ROLE, percent, rateTone } from "@/src/components/coach/labels";
import { EventCard } from "@/src/components/event-card/event-card";
import { TeamGoalsLink } from "@/src/components/goals/team-goals-link";
import { CountUp } from "@/src/components/ui/count-up";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useT } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";
import { SpeedMeter } from "@/src/components/viz/speed-meter";
import { TeamLoadPanel } from "@/src/components/wearables/team-load-panel";

/**
 * C4 — team page. Coaches (`canManage`) see the roster, virtualised (spec 050, 19.1); a family
 * sees coaches + upcoming only. Rendered by the `/teams/[id]` route and by the coach Roster
 * detail pane on tablets.
 */
export function TeamDetailList({
  d,
  onRefresh,
}: {
  d: TeamDetail;
  onRefresh: () => Promise<unknown>;
}) {
  const t = useT();
  const cfg = localizedSport(t, d.team.sportKey);
  return (
    <ListScreen
      data={d.canManage ? d.roster : []}
      grouped
      keyExtractor={(r) => r.athlete.id}
      renderItem={(r, i) => <RosterRow r={r} first={i === 0} sportKey={d.team.sportKey} />}
      onRefresh={onRefresh}
      header={
        <>
          <TeamPoster d={d} index={0} />
          <Rise index={1} className="gap-6">
            <TeamVenue
              branchName={d.branchName}
              seasonName={d.seasonName}
              sportKey={d.team.sportKey}
            />
            {d.canManage ? <Capacity d={d} /> : null}
          </Rise>
          <Rise index={2}>
            <Coaches d={d} />
          </Rise>
          {d.canManage ? <SquadAttendance d={d} /> : null}
          {d.canManage ? (
            <Section title={`${cfg.terminology.squad} · ${d.roster.length}`} pictogram="athlete">
              {null}
            </Section>
          ) : null}
        </>
      }
      empty={
        d.canManage ? (
          <Empty
            compact
            pictogram="athlete"
            title={t("mobile.coach.team.noAthletes")}
            description={t("mobile.coach.state.noAthletesBody")}
          />
        ) : null
      }
      footer={
        <>
          {d.canManage ? <TeamGoalsLink teamId={d.team.id} /> : null}
          {d.canManage ? <TeamLoadPanel teamId={d.team.id} /> : null}
          <Section title={t("console.matches.upcoming")} pictogram="session">
            {d.upcoming.length ? (
              <View className="gap-3">
                {d.upcoming.map((s) => (
                  <EventCard key={s.event.id} summary={s} mode={d.canManage ? "coach" : "family"} />
                ))}
              </View>
            ) : (
              <Empty
                compact
                pictogram="session"
                title={t("mobile.coach.team.nothingScheduled")}
                description={t("mobile.coach.state.nothingScheduledBody")}
              />
            )}
          </Section>
        </>
      }
    />
  );
}

/** A self-loading team detail for a tablet detail pane (no route, its own list). */
export function TeamDetailPane({ id }: { id: Id<"team"> }) {
  const t = useT();
  const q = useTeam(id);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.team")}>
      {(d) => <TeamDetailList d={d} onRefresh={q.refetch} />}
    </QueryState>
  );
}

/** Places taken against the team's capacity, for staff only (the server's `canManage`). */
function Capacity({ d }: { d: TeamDetail }) {
  const t = useT();
  const cfg = localizedSport(t, d.team.sportKey);
  return (
    <Card className="gap-1.5">
      <View className="flex-row justify-between">
        <Text className="font-body-semibold text-sm text-foreground">{cfg.terminology.squad}</Text>
        <DataNum className="text-sm text-muted">
          {t("mobile.coach.team.places", { count: d.roster.length, capacity: d.team.capacity })}
        </DataNum>
      </View>
      <CapacityBar count={d.roster.length} capacity={d.team.capacity} />
    </Card>
  );
}

function Coaches({ d }: { d: TeamDetail }) {
  const t = useT();
  if (!d.coaches.length) return null;
  const sorted = [...d.coaches].sort((a, b) =>
    a.role === b.role
      ? a.displayName.localeCompare(b.displayName)
      : a.role === "head_coach"
        ? -1
        : 1,
  );
  return (
    <Section title={t("nav.item.coaches")} pictogram="coach">
      <View className="gap-2">
        {sorted.map((c) => {
          const [first = "", ...rest] = c.displayName.split(" ");
          return (
            <StripeRow
              key={c.id}
              testID={`team.coach.${c.id}`}
              programme={programmeOf(d.team.sportKey)}
              title={c.displayName}
              subtitle={t(COACH_ROLE_KEY[c.role])}
              accessibilityLabel={`${c.displayName}, ${t(COACH_ROLE_KEY[c.role])}`}
              leading={
                <Face
                  kind="staff"
                  size="base"
                  userId={c.userId || null}
                  firstName={first}
                  lastName={rest.join(" ")}
                  seed={c.id}
                />
              }
            />
          );
        })}
      </View>
    </Section>
  );
}

/**
 * Squad attendance: the squad average as a ring, then every athlete's rate as a leaning bar,
 * lowest first so the athletes to check on lead. Built from the roster's own rates.
 */
function SquadAttendance({ d }: { d: TeamDetail }) {
  const t = useT();
  const toneColour = useCSSVariable(programmeTone(d.team.sportKey).colorVar);
  const accent = useCSSVariable("--color-accent");
  const ringColour =
    typeof toneColour === "string" ? toneColour : typeof accent === "string" ? accent : "";
  const rated = d.roster.filter((r) => r.attendanceRate !== null);
  if (rated.length === 0) return null;
  const avg = rated.reduce((n, r) => n + (r.attendanceRate ?? 0), 0) / rated.length;
  const sorted = [...rated].sort((a, b) => (a.attendanceRate ?? 0) - (b.attendanceRate ?? 0));
  const avgPct = Math.round(avg);
  return (
    <Rise index={3}>
      <Section title={t("mobile.viz.squadAttendance")} pictogram="attendance">
        <Card className="gap-4">
          <View className="flex-row items-center gap-4">
            <ProgressRing
              testID="team.attendance.ring"
              value={avgPct}
              color={ringColour}
              size={64}
              label={t("mobile.viz.squadAttendance")}
            >
              <View className="flex-row items-baseline">
                <CountUp value={avgPct} className="text-xl leading-6" />
                <Text className="font-body-bold text-xs text-muted">%</Text>
              </View>
            </ProgressRing>
            <View className="flex-1 gap-1">
              <Eyebrow>{t("mobile.coach.team.squadAverage")}</Eyebrow>
              <Text className="font-body text-sm text-muted">
                {t("mobile.coach.team.acrossAthletes", { count: rated.length })}
              </Text>
            </View>
          </View>
          <View className="gap-2.5">
            {sorted.map((r) => (
              <View
                key={r.athlete.id}
                accessible
                accessibilityLabel={`${r.athlete.firstName} ${r.athlete.lastName}: ${percent(r.attendanceRate)}`}
                className="flex-row items-center gap-3"
              >
                <Text numberOfLines={1} className="w-24 font-body text-sm text-foreground">
                  {r.athlete.firstName} {r.athlete.lastName.charAt(0)}.
                </Text>
                <View className="flex-1">
                  <SpeedMeter value={(r.attendanceRate ?? 0) / 100} height={8} />
                </View>
                <DataNum className="w-11 text-end text-sm">{percent(r.attendanceRate)}</DataNum>
              </View>
            ))}
          </View>
        </Card>
      </Section>
    </Rise>
  );
}

function RosterRow({ r, first, sportKey }: { r: RosterEntry; first: boolean; sportKey: string }) {
  const t = useT();
  const role = SQUAD_ROLE[r.enrollment.squadRole];
  const name = `${r.athlete.firstName} ${r.athlete.lastName}`;
  return (
    <PressableFeedback
      testID={`team.roster.${r.athlete.id}`}
      accessibilityRole="button"
      accessibilityLabel={t(
        role ? "mobile.coach.team.rowLabelWithRole" : "mobile.coach.team.rowLabel",
        {
          name,
          age: r.age,
          role: role ? t(role.labelKey) : "",
          rate: percent(r.attendanceRate),
        },
      )}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: r.athlete.id } })}
      className={`flex-row items-center gap-3 px-3 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <PressableFeedback.Highlight />
      <Face
        kind="athlete"
        size="base"
        firstName={r.athlete.firstName}
        lastName={r.athlete.lastName}
        photoUrl={r.athlete.photoUrl}
        seed={r.athlete.id}
        avatar={r.athlete.avatar}
        sportKey={sportKey}
      />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-1.5">
          {r.enrollment.jerseyNumber != null ? (
            <Text className="font-body-bold text-sm text-muted">#{r.enrollment.jerseyNumber}</Text>
          ) : null}
          <Text
            numberOfLines={1}
            className="flex-shrink font-body-semibold text-base text-foreground"
          >
            {name}
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text className="font-body text-xs text-muted">
            {t("mobile.coach.team.age", { age: r.age })}
          </Text>
          {role ? <Pill label={t(role.labelKey)} tone={role.tone} /> : null}
        </View>
      </View>
      <View className="w-16 items-end gap-1">
        <DataNum className="text-sm">{percent(r.attendanceRate)}</DataNum>
        <View className="w-full">
          <SpeedMeter value={(r.attendanceRate ?? 0) / 100} height={5} />
        </View>
        {rateTone(r.attendanceRate) === "danger" ? (
          <Pill label={t("mobile.labels.concern.low")} tone="danger" />
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableFeedback>
  );
}
