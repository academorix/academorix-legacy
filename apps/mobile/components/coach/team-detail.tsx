import type { RosterEntry, TeamDetail } from "@academorix/api";
import { useTeam } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, MapPin } from "lucide-react-native";
import { Text, View } from "react-native";

import { CapacityBar } from "@/components/coach/capacity-bar";
import {
  COACH_ROLE_KEY,
  LEVEL_KEY,
  SQUAD_ROLE,
  percent,
  rateTone,
} from "@/components/coach/labels";
import { SportIcon } from "@/components/coach/sport-icon";
import { EventCard } from "@/components/event-card";
import { TeamGoalsLink } from "@/components/goals/team-goals-link";
import { Avatar } from "@/components/ui/avatar";
import { StaffAvatar } from "@/components/ui/staff-avatar";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { localizedSport } from "@/lib/domain-labels";
import { useT } from "@/lib/i18n";
import { AttendanceRing } from "@/components/viz/attendance-ring";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { TeamLoadPanel } from "@/components/wearables/team-load-panel";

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
          <Header d={d} />
          <Coaches d={d} />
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
          <Empty compact pictogram="athlete" title={t("mobile.coach.team.noAthletes")} />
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
              <Empty compact pictogram="session" title={t("mobile.coach.team.nothingScheduled")} />
            )}
          </Section>
        </>
      }
    />
  );
}

/** A self-loading team detail for a tablet detail pane (no route, its own list). */
export function TeamDetailPane({ id }: { id: Id<"team"> }) {
  const q = useTeam(id);
  return <QueryState query={q}>{(d) => <TeamDetailList d={d} onRefresh={q.refetch} />}</QueryState>;
}

function Header({ d }: { d: TeamDetail }) {
  const t = useT();
  const { team } = d;
  const cfg = localizedSport(t, team.sportKey);
  return (
    <Card className="gap-4">
      <View className="flex-row items-center gap-3">
        <SportIcon sportKey={team.sportKey} size={32} />
        <View className="flex-1">
          <Title className="text-2xl leading-7">{team.name}</Title>
          <Text className="font-body text-sm text-muted">
            {cfg.name} · {team.ageGroup} · {t(LEVEL_KEY[team.level])}
          </Text>
        </View>
      </View>
      <ProgrammeTag sportKey={team.sportKey} />
      <View className="flex-row flex-wrap gap-x-4 gap-y-1">
        <View className="flex-row items-center gap-1">
          <Icon as={MapPin} size={14} color="muted" />
          <Text className="font-body text-sm text-muted">{d.branchName}</Text>
        </View>
        <Text className="font-body text-sm text-muted">
          {t("mobile.coach.team.season", { name: d.seasonName })}
        </Text>
      </View>
      {d.canManage ? (
        <View className="gap-1.5">
          <View className="flex-row justify-between">
            <Text className="font-body-semibold text-sm text-foreground">
              {cfg.terminology.squad}
            </Text>
            <DataNum className="text-sm text-muted">
              {t("mobile.coach.team.places", { count: d.roster.length, capacity: team.capacity })}
            </DataNum>
          </View>
          <CapacityBar count={d.roster.length} capacity={team.capacity} />
        </View>
      ) : null}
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
            <View
              key={c.id}
              accessible
              accessibilityLabel={`${c.displayName}, ${t(COACH_ROLE_KEY[c.role])}`}
              className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-3"
            >
              <StaffAvatar
                userId={c.userId || null}
                role="coach"
                firstName={first}
                lastName={rest.join(" ")}
                fallbackPhotoUrl={c.avatarUrl}
                seed={c.id}
              />
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">
                  {c.displayName}
                </Text>
                <Text className="font-body text-sm text-muted">{t(COACH_ROLE_KEY[c.role])}</Text>
              </View>
            </View>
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
  const rated = d.roster.filter((r) => r.attendanceRate !== null);
  if (rated.length === 0) return null;
  const avg = rated.reduce((n, r) => n + (r.attendanceRate ?? 0), 0) / rated.length;
  const sorted = [...rated].sort((a, b) => (a.attendanceRate ?? 0) - (b.attendanceRate ?? 0));
  return (
    <Section title={t("mobile.viz.squadAttendance")} pictogram="attendance">
      <Card className="gap-4">
        <View className="flex-row items-center gap-4">
          <AttendanceRing rate={avg} size={72} label={t("mobile.viz.squadAttendance")} />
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
              <DataNum className="w-11 text-right text-sm">{percent(r.attendanceRate)}</DataNum>
            </View>
          ))}
        </View>
      </Card>
    </Section>
  );
}

function RosterRow({ r, first, sportKey }: { r: RosterEntry; first: boolean; sportKey: string }) {
  const t = useT();
  const role = SQUAD_ROLE[r.enrollment.squadRole];
  const name = `${r.athlete.firstName} ${r.athlete.lastName}`;
  return (
    <PressableFeedback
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
      <Avatar
        role="athlete"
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
