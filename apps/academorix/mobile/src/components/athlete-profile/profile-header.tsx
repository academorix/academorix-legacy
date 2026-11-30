import type { AthleteDetail } from "@academorix/api";
import { useAthleteAvatarUrl, useTeam } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { COACH_ROLE_KEY, SQUAD_ROLE } from "@/src/components/coach/labels";
import { Avatar } from "@/src/components/ui/avatar";
import { CountUp } from "@/src/components/ui/count-up";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Eyebrow } from "@/src/components/ui/typography";
import { attendanceTrend } from "@/src/components/shared/attendance-panel";
import { TrendChart } from "@/src/components/viz/trend-chart";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

import { EligibilityBadges } from "./eligibility-card";

/**
 * The child profile's opening block (map: MobileFamilyChild 1, 4, 5, 7 to 9): the poster in the
 * child's first team's programme tone with their drawn character on the end side, then the one
 * secondary action (change the character, only when the server says `can.editAvatar`) and the
 * status pills. Words and faces come from what the server returned.
 */
export function ProfilePoster({ d, index }: { d: AthleteDetail; index: number }) {
  const { t } = useI18n();
  const { athlete } = d;
  const first = d.enrollments[0];
  // The stylised avatar (row 12.25) while photo consent stands; the usual photo otherwise.
  const avatarUrl = useAthleteAvatarUrl(athlete.id);
  const eyebrow = first
    ? `${first.team.name} · ${t("mobile.players.detail.age", { age: d.age })}`
    : t("mobile.players.detail.age", { age: d.age });
  return (
    <HeroPoster
      testID="player.poster"
      index={index}
      programme={first?.sportKey}
      eyebrow={eyebrow}
      title={`${athlete.firstName} ${athlete.lastName}`}
      cutout={
        <Avatar
          role="athlete"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={avatarUrl ?? athlete.photoUrl}
          seed={athlete.id}
          avatar={athlete.avatar}
          sportKey={first?.sportKey}
          dateOfBirth={athlete.dateOfBirth}
          joinedOn={athlete.joinedOn}
          size="xl"
        />
      }
    />
  );
}

/** The change-the-character button and the status pills under the poster. */
export function ProfileStatus({ d }: { d: AthleteDetail }) {
  const { t } = useI18n();
  const { athlete } = d;
  const hasPills =
    athlete.status === "suspended" ||
    athlete.status === "archived" ||
    Boolean(d.eligibility.status) ||
    d.documentAlerts.expired > 0 ||
    d.documentAlerts.expiring > 0;
  if (!d.can.editAvatar && !hasPills) return null;
  return (
    <View className="gap-3">
      {hasPills ? (
        <View className="flex-row flex-wrap gap-1.5">
          {athlete.status === "suspended" ? (
            <Pill label={t("mobile.players.detail.suspended")} tone="danger" />
          ) : null}
          {athlete.status === "archived" ? (
            <Pill label={t("mobile.players.detail.archived")} tone="neutral" />
          ) : null}
          <EligibilityBadges eligibility={d.eligibility} alerts={d.documentAlerts} />
        </View>
      ) : null}
      {/* The server decides: the child's guardians and the athlete themself (`can.editAvatar`). */}
      {d.can.editAvatar ? (
        <View className="flex-row">
          <Button
            size="sm"
            className="min-h-11"
            variant="secondary"
            testID="player.avatar"
            accessibilityLabel={t("avatar.child.open")}
            onPress={() => router.push({ pathname: "/avatar", params: { athleteId: athlete.id } })}
          >
            <Button.Label>{t("avatar.child.open")}</Button.Label>
          </Button>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Attendance at a glance: the ring fills once to the server's rate, the count of recent sessions
 * attended counts up once, and the trend is drawn and written. No rate yet says so in words.
 */
export function ProfileGlance({ d }: { d: AthleteDetail }) {
  const { t } = useI18n();
  const tone = programmeTone(d.enrollments[0]?.sportKey);
  const toneColour = useCSSVariable(tone.colorVar);
  const accent = useCSSVariable("--color-accent");
  const ringColour =
    typeof toneColour === "string" ? toneColour : typeof accent === "string" ? accent : "";
  const trend = attendanceTrend(d.recent);
  const attended = d.recent.filter(
    (r) => r.attendance === "present" || r.attendance === "late",
  ).length;
  const recorded = d.recent.filter(
    (r) => r.attendance !== null && r.attendance !== "excused",
  ).length;
  const pct = d.attendanceRate === null ? null : Math.round(d.attendanceRate);
  return (
    <Card className="flex-row items-center gap-4">
      {pct !== null ? (
        <ProgressRing
          testID="player.glance.ring"
          value={pct}
          color={ringColour}
          size={96}
          label={t("mobile.viz.attendance")}
        >
          <View className="flex-row items-baseline">
            <CountUp value={pct} className="text-3xl leading-8" />
            <Text className="font-body-bold text-sm text-muted">%</Text>
          </View>
        </ProgressRing>
      ) : null}
      <View className="flex-1 gap-2">
        <Eyebrow>{t("mobile.viz.attendance")}</Eyebrow>
        {trend.length > 1 ? (
          <TrendChart
            values={trend}
            height={36}
            accessibilityLabel={t("mobile.viz.attendanceTrend", {
              count: trend.length,
              pct: Math.round(trend[trend.length - 1] ?? 0),
            })}
          />
        ) : null}
        {recorded === 0 ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.athleteProfile.glance.none")}
          </Text>
        ) : (
          <View
            accessible
            accessibilityLabel={t("mobile.athleteProfile.glance.a11y", { attended, recorded })}
            className="flex-row items-baseline gap-1.5"
          >
            <CountUp value={attended} className="text-2xl leading-7" />
            <Text className="flex-1 font-body text-sm text-muted">
              {t("mobile.athleteProfile.glance.of", { recorded })}
            </Text>
          </View>
        )}
      </View>
    </Card>
  );
}

/** One stripe row per team the child is in; tapping opens the team page. */
export function ProfileTeams({ d }: { d: AthleteDetail }) {
  const { t } = useI18n();
  if (d.enrollments.length === 0) return null;
  return (
    <Section title={t("mobile.athleteProfile.teams.title")} pictogram="athlete">
      <View className="gap-2">
        {d.enrollments.map((en) => {
          const role = SQUAD_ROLE[en.squadRole];
          const subtitle = [
            en.jerseyNumber != null ? `#${en.jerseyNumber}` : null,
            role ? t(role.labelKey) : null,
            en.team.ageGroup,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <StripeRow
              key={en.id}
              testID={`player.team.${en.id}`}
              programme={programmeOf(en.sportKey)}
              title={en.team.name}
              subtitle={subtitle}
              accessibilityLabel={
                role
                  ? t("mobile.players.detail.teamRoleLabel", {
                      team: en.team.name,
                      role: t(role.labelKey),
                    })
                  : t("mobile.players.detail.teamLabel", { team: en.team.name })
              }
              trailing={<Icon as={ChevronRight} mirror size={16} color="muted" />}
              onPress={() => router.push({ pathname: "/teams/[id]", params: { id: en.team.id } })}
            />
          );
        })}
      </View>
    </Section>
  );
}

/**
 * The coaches of the child's teams, official photo round with the verified mark. Each team asks
 * the server for its own page (`useTeam`, the same call the team page makes); nothing is drawn
 * until the coaches are known, so there is never an empty heading.
 */
export function ProfileCoaches({ d }: { d: AthleteDetail }) {
  return (
    <>
      {d.enrollments.map((en) => (
        <TeamCoaches
          key={en.id}
          teamId={en.team.id}
          teamName={en.team.name}
          sportKey={en.sportKey}
        />
      ))}
    </>
  );
}

function TeamCoaches({
  teamId,
  teamName,
  sportKey,
}: {
  teamId: Id<"team">;
  teamName: string;
  sportKey: string;
}) {
  const { t } = useI18n();
  const q = useTeam(teamId);
  const coaches = q.data?.coaches ?? [];
  if (coaches.length === 0) return null;
  const sorted = [...coaches].sort((a, b) =>
    a.role === b.role
      ? a.displayName.localeCompare(b.displayName)
      : a.role === "head_coach"
        ? -1
        : 1,
  );
  return (
    <Section
      title={t("mobile.athleteProfile.coaches.forTeam", { team: teamName })}
      pictogram="coach"
    >
      <View className="gap-2">
        {sorted.map((c) => {
          const [first = "", ...rest] = c.displayName.split(" ");
          return (
            <StripeRow
              key={c.id}
              testID={`player.coach.${c.id}`}
              programme={programmeOf(sportKey)}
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
