import type { AthleteDetail } from "@academorix/api";
import { useAthlete, useAthleteAvatarUrl } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, PressableFeedback } from "heroui-native";
import { HeartPulse, MessageSquareWarning, SlidersHorizontal } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { CareerTimeline } from "@/components/athlete-profile/career-timeline";
import { moduleOn } from "@/lib/config";
import { ConsentsSection } from "@/components/athlete-profile/consents-section";
import { DocumentsSection } from "@/components/athlete-profile/documents-section";
import { EligibilityBadges, EligibilityCard } from "@/components/athlete-profile/eligibility-card";
import { GuardiansSection } from "@/components/athlete-profile/guardians-section";

import { AiCard } from "@/components/ai/ai-card";
import { AssessSheet } from "@/components/coach/assess-sheet";
import { SQUAD_ROLE } from "@/components/coach/labels";
import { AthleteNotesSection } from "@/components/coach-notes/coach-notes";
import { ProfileGoalsSection } from "@/components/goals/goals-list";
import { EnrollmentCard } from "@/components/player-card/enrollment-card";
import { ATTENDANCE } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Title } from "@/components/ui/typography";
import { AttendancePanel } from "@/components/shared/attendance-panel";
import { QueryState, Screen } from "@/components/ui/screen";
import { FootbarCard } from "@/components/wearables/footbar-card";
import { Section } from "@/components/ui/section";
import { dayLabel, time } from "@/lib/format";
import { useSignedIn } from "@/lib/session";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";

type EnrollmentWithTeam = AthleteDetail["enrollments"][number];

/**
 * C6 + M2 — athlete profile for coaches and families. The server decides who may assess
 * (coach), change consents / contact preferences and add documents (guardians); coaches see
 * documents, eligibility and consents read-only. Family: "Add document" is the one volt action.
 */
export default function PlayerDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useAthlete(id as Id<"athlete">);
  const [assessing, setAssessing] = useState<EnrollmentWithTeam | null>(null);
  const { me } = useSignedIn();
  return (
    <QueryState query={q}>
      {(d) => {
        const name = `${d.athlete.firstName} ${d.athlete.lastName}`;
        return (
          <>
            <Screen onRefresh={q.refetch}>
              <Stack.Screen options={{ title: name }} />
              <Header d={d} />
              {d.athlete.medicalNotes ? <MedicalNote note={d.athlete.medicalNotes} /> : null}
              {/* Academorix AI, coach view only. Only kind/id/name reach it. */}
              {d.canEditAttributes ? (
                <AiCard
                  topic="coach.player-summary"
                  title={t("mobile.players.detail.glance", { name: d.athlete.firstName })}
                  description={t("mobile.players.detail.aiDescription")}
                  record={{ kind: "athlete", id: d.athlete.id, label: name }}
                />
              ) : null}

              <Section title={t("mobile.players.detail.progress")}>
                <View className="gap-4">
                  {d.enrollments.map((en) => (
                    <View key={en.id} className="gap-2">
                      <EnrollmentCard detail={d} enrollment={en} />
                      {d.canEditAttributes ? (
                        <Button
                          variant="secondary"
                          onPress={() => setAssessing(en)}
                          accessibilityLabel={t("mobile.players.detail.assessLabel", {
                            name,
                            team: en.team.name,
                          })}
                        >
                          <Icon as={SlidersHorizontal} size={16} />
                          <Button.Label className="font-body-semibold">
                            {t("mobile.players.detail.assessButton", { team: en.team.name })}
                          </Button.Label>
                        </Button>
                      ) : null}
                    </View>
                  ))}
                  {d.enrollments.length === 0 ? (
                    <Text className="px-1 font-body text-muted">
                      {t("mobile.players.detail.notEnrolled")}
                    </Text>
                  ) : null}
                </View>
              </Section>

              {/* Goals: a guardian cheers (and proposes for under-12s); a coach decides. */}
              <ProfileGoalsSection athleteId={d.athlete.id} />

              {/* Coach notes: staff write on their teams; the family reads what was shared. */}
              <AthleteNotesSection
                athleteId={d.athlete.id}
                teams={d.enrollments.map((en) => ({ id: en.team.id, name: en.team.name }))}
              />

              {/* Footbar link status + sessions; connecting stays on the Progress tab. */}
              <FootbarCard athleteId={d.athlete.id} primary={false} hideUnlessLinked />
              <EligibilityCard eligibility={d.eligibility} />
              <DocumentsSection
                athleteId={d.athlete.id}
                firstName={d.athlete.firstName}
                documents={d.documents}
                canAdd={d.can.addDocument}
                primary={d.can.addDocument}
              />
              <ConsentsSection
                athleteId={d.athlete.id}
                firstName={d.athlete.firstName}
                consents={d.consents}
                editable={d.can.editConsents}
              />
              <GuardiansSection
                athleteId={d.athlete.id}
                guardians={d.guardians}
                meId={me.user.id}
                canEditPreferences={d.can.editPreferences}
              />
              <CareerTimeline athleteId={d.athlete.id} />
              <Recent d={d} />
              {d.canEditAttributes && moduleOn("raiseConcern") ? (
                <Button
                  variant="danger-soft"
                  onPress={() =>
                    router.push({
                      pathname: "/safety/concern",
                      params: { athleteId: d.athlete.id },
                    })
                  }
                  accessibilityLabel={t("mobile.players.detail.concernedLabel", { name })}
                >
                  <Icon as={MessageSquareWarning} size={16} color="danger" />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.players.detail.concerned")}
                  </Button.Label>
                </Button>
              ) : null}
            </Screen>
            {assessing ? (
              <AssessSheet
                open
                onClose={() => setAssessing(null)}
                enrollment={assessing}
                athleteName={name}
                teamName={assessing.team.name}
              />
            ) : null}
          </>
        );
      }}
    </QueryState>
  );
}

function Header({ d }: { d: AthleteDetail }) {
  const { t } = useI18n();
  const { athlete } = d;
  // The stylised avatar (row 12.25) while photo consent stands; the usual photo otherwise.
  const avatarUrl = useAthleteAvatarUrl(athlete.id);
  return (
    <View className="items-center gap-3 pt-2">
      <Avatar
        role="athlete"
        firstName={athlete.firstName}
        lastName={athlete.lastName}
        photoUrl={avatarUrl ?? athlete.photoUrl}
        seed={athlete.id}
        avatar={athlete.avatar}
        sportKey={d.enrollments[0]?.sportKey}
        dateOfBirth={athlete.dateOfBirth}
        joinedOn={athlete.joinedOn}
        size="xl"
      />
      <View className="items-center gap-0.5">
        <Title className="text-center">
          {athlete.firstName} {athlete.lastName}
        </Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.players.detail.age", { age: d.age })}
        </Text>
      </View>
      {/* The server decides: the child's guardians and the athlete themself (`can.editAvatar`). */}
      {d.can.editAvatar ? (
        <Button
          size="sm"
          variant="secondary"
          testID="player.avatar"
          onPress={() => router.push({ pathname: "/avatar", params: { athleteId: athlete.id } })}
        >
          <Button.Label>{t("avatar.child.open")}</Button.Label>
        </Button>
      ) : null}
      <View className="flex-row flex-wrap justify-center gap-1.5">
        {d.enrollments.map((en) => {
          const role = SQUAD_ROLE[en.squadRole];
          return (
            <PressableFeedback
              key={en.id}
              accessibilityRole="button"
              accessibilityLabel={
                role
                  ? t("mobile.players.detail.teamRoleLabel", {
                      team: en.team.name,
                      role: t(role.labelKey),
                    })
                  : t("mobile.players.detail.teamLabel", { team: en.team.name })
              }
              onPress={() => router.push({ pathname: "/teams/[id]", params: { id: en.team.id } })}
              className="flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5"
            >
              <Text className="font-body-semibold text-xs text-foreground">
                {en.jerseyNumber != null ? `#${en.jerseyNumber} · ` : ""}
                {en.team.name}
              </Text>
              {role ? (
                <Text className="font-body text-xs text-muted">· {t(role.labelKey)}</Text>
              ) : null}
            </PressableFeedback>
          );
        })}
        {athlete.status === "suspended" ? (
          <Pill label={t("mobile.players.detail.suspended")} tone="danger" />
        ) : null}
        {athlete.status === "archived" ? (
          <Pill label={t("mobile.players.detail.archived")} tone="neutral" />
        ) : null}
        <EligibilityBadges eligibility={d.eligibility} alerts={d.documentAlerts} />
      </View>
      <View className="w-full">
        <AttendancePanel rate={d.attendanceRate} recent={d.recent} />
      </View>
    </View>
  );
}

function MedicalNote({ note }: { note: string }) {
  const { t } = useI18n();
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.players.detail.medicalNoteLabel", { note })}
      className="flex-row gap-3 rounded-md border border-danger bg-danger-soft p-4"
    >
      <Icon as={HeartPulse} size={20} color="danger-soft-foreground" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-danger-soft-foreground">
          {t("mobile.players.detail.medicalNote")}
        </Text>
        <Text className="font-body text-sm text-foreground">{note}</Text>
      </View>
    </View>
  );
}

function Recent({ d }: { d: AthleteDetail }) {
  const { t } = useI18n();
  if (!d.recent.length) return null;
  return (
    <Section title={t("mobile.players.detail.recent")} pictogram="attendance">
      <View className="overflow-hidden rounded-md border border-border bg-surface">
        {d.recent.map((r, i) => {
          const terms = localizedSport(t, r.event.sportKey).terminology;
          const kind = r.event.kind === "match" ? terms.event : terms.training;
          const status = r.attendance ? ATTENDANCE[r.attendance] : null;
          return (
            <PressableFeedback
              key={r.event.id}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.players.detail.recentLabel", {
                kind,
                title: r.event.title,
                day: dayLabel(r.event.startsAt),
                status: status
                  ? t(status.labelKey)
                  : t("mobile.players.detail.notRecorded").toLowerCase(),
              })}
              onPress={() => router.push({ pathname: "/events/[id]", params: { id: r.event.id } })}
              className={`flex-row items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <View className="flex-1">
                <Text className="font-body-semibold text-xs text-muted">
                  {kind} · {r.team.name}
                </Text>
                <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
                  {r.event.title}
                </Text>
                <Text className="font-body text-xs text-muted">
                  {dayLabel(r.event.startsAt)} · {time(r.event.startsAt)}
                </Text>
              </View>
              {r.event.status === "cancelled" ? (
                <Pill label={t("mobile.labels.state.cancelled")} tone="danger" />
              ) : status ? (
                <Pill label={t(status.labelKey)} tone={status.tone} />
              ) : (
                <Pill label={t("mobile.players.detail.notRecorded")} />
              )}
            </PressableFeedback>
          );
        })}
      </View>
    </Section>
  );
}
