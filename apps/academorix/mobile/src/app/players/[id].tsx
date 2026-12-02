import type { AthleteDetail } from "@academorix/api";
import { useAthlete } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import {
  ChevronRight,
  HeartPulse,
  MessageSquareWarning,
  SlidersHorizontal,
} from "lucide-react-native";
import { Text, View } from "react-native";

import { CareerTimeline } from "@/src/components/athlete-profile/career-timeline";
import { moduleOn } from "@/src/functions/config.function";
import { ConsentsSection } from "@/src/components/athlete-profile/consents-section";
import { DocumentsSection } from "@/src/components/athlete-profile/documents-section";
import { EligibilityCard } from "@/src/components/athlete-profile/eligibility-card";
import { GuardiansSection } from "@/src/components/athlete-profile/guardians-section";
import {
  ProfileCoaches,
  ProfileGlance,
  ProfilePoster,
  ProfileStatus,
  ProfileTeams,
} from "@/src/components/athlete-profile/profile-header";

import { AiCard } from "@/src/components/ai/ai-card";
import { AthleteNotesSection } from "@/src/components/coach-notes/coach-notes";
import { ProfileGoalsSection } from "@/src/components/goals/goals-list";
import { EnrollmentCard } from "@/src/components/player-card/enrollment-card";
import { AddToWalletEntry } from "@/src/components/wallet/add-to-wallet-entry";
import { ATTENDANCE } from "@/src/components/status/status";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { FootbarCard } from "@/src/components/wearables/footbar-card";
import { Section } from "@/src/components/ui/section";
import { dayLabel, time } from "@/src/functions/format.function";
import { useSignedIn } from "@/src/components/session/session";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { programmeOf } from "@/src/functions/programme.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/**
 * C6 + M2 — athlete profile for coaches and families. The server decides who may assess
 * (coach), change consents / contact preferences and add documents (guardians); coaches see
 * documents, eligibility and consents read-only. Family: "Add document" is the one volt action.
 */
export default function PlayerDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useAthlete(id as Id<"athlete">);
  const { me } = useSignedIn();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.player")}>
      {(d) => {
        const name = `${d.athlete.firstName} ${d.athlete.lastName}`;
        return (
          <Screen onRefresh={q.refetch}>
            <Stack.Screen options={{ title: name }} />
            <ProfilePoster d={d} index={0} />
            <Rise index={1} className="gap-6">
              <ProfileStatus d={d} />
              <ProfileGlance d={d} />
            </Rise>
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

            <Rise index={2} className="gap-6">
              <ProfileTeams d={d} />
              <ProfileCoaches d={d} />
            </Rise>

            <Section title={t("mobile.players.detail.progress")}>
              <View className="gap-4">
                {d.enrollments.map((en) => (
                  <View key={en.id} className="gap-2">
                    <EnrollmentCard detail={d} enrollment={en} />
                    {d.canEditAttributes ? (
                      <Button
                        variant="secondary"
                        testID={`player.assess.${en.id}`}
                        onPress={() =>
                          router.push({
                            pathname: "/assess",
                            params: { athleteId: d.athlete.id, enrollmentId: en.id },
                          })
                        }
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
                  <Empty
                    compact
                    testID="player.notEnrolled"
                    pictogram="athlete"
                    title={t("mobile.players.detail.notEnrolled")}
                    description={t("mobile.family.state.notEnrolledBody")}
                  />
                ) : null}
              </View>
            </Section>

            {/* Wallet pass (guardian or the athlete themself; the entry hides itself otherwise). */}
            <AddToWalletEntry detail={d} />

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
                variant="secondary"
                testID="player.concern"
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
        );
      }}
    </QueryState>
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
        <Text className="font-body text-sm text-foreground">{memberText(note)}</Text>
      </View>
    </View>
  );
}

function Recent({ d }: { d: AthleteDetail }) {
  const { t } = useI18n();
  if (!d.recent.length) return null;
  return (
    <Section title={t("mobile.players.detail.recent")} pictogram="attendance">
      <View className="gap-2">
        {d.recent.map((r) => {
          const terms = localizedSport(t, r.event.sportKey).terminology;
          const kind = r.event.kind === "match" ? terms.event : terms.training;
          const status = r.attendance ? ATTENDANCE[r.attendance] : null;
          return (
            <StripeRow
              key={r.event.id}
              testID={`player.recent.${r.event.id}`}
              programme={programmeOf(r.event.sportKey)}
              title={r.event.title}
              subtitle={`${kind} · ${r.team.name} · ${dayLabel(r.event.startsAt)} · ${time(r.event.startsAt)}`}
              accessibilityLabel={t("mobile.players.detail.recentLabel", {
                kind,
                title: r.event.title,
                day: dayLabel(r.event.startsAt),
                status: status
                  ? t(status.labelKey)
                  : t("mobile.players.detail.notRecorded").toLowerCase(),
              })}
              onPress={() => router.push({ pathname: "/events/[id]", params: { id: r.event.id } })}
              trailing={
                <View className="flex-row items-center gap-2">
                  {r.event.status === "cancelled" ? (
                    <Pill label={t("mobile.labels.state.cancelled")} tone="danger" />
                  ) : status ? (
                    <Pill label={t(status.labelKey)} tone={status.tone} />
                  ) : (
                    <Pill label={t("mobile.players.detail.notRecorded")} />
                  )}
                  <Icon as={ChevronRight} mirror size={16} color="muted" />
                </View>
              }
            />
          );
        })}
      </View>
    </Section>
  );
}
