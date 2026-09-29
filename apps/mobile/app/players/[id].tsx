import type { AthleteDetail } from "@academorix/api";
import { useAthlete } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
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

type EnrollmentWithTeam = AthleteDetail["enrollments"][number];

/**
 * C6 + M2 — athlete profile for coaches and families. The server decides who may assess
 * (coach), change consents / contact preferences and add documents (guardians); coaches see
 * documents, eligibility and consents read-only. Family: "Add document" is the one volt action.
 */
export default function PlayerDetail() {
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
              {/* Academorix AI (coming soon), coach view only. Only kind/id/name reach it. */}
              {d.canEditAttributes ? (
                <AiCard
                  topic="coach.player-summary"
                  title={`${d.athlete.firstName} at a glance`}
                  description="Will summarise recent attendance, assessments and coach notes. Medical and safeguarding records are never included."
                  record={{ kind: "athlete", id: d.athlete.id, label: name }}
                />
              ) : null}

              <Section title="Progress">
                <View className="gap-4">
                  {d.enrollments.map((en) => (
                    <View key={en.id} className="gap-2">
                      <EnrollmentCard detail={d} enrollment={en} />
                      {d.canEditAttributes ? (
                        <Button
                          variant="secondary"
                          onPress={() => setAssessing(en)}
                          accessibilityLabel={`Assess ${name} for ${en.team.name}`}
                        >
                          <Icon as={SlidersHorizontal} size={16} />
                          <Button.Label className="font-body-semibold">
                            Assess · {en.team.name}
                          </Button.Label>
                        </Button>
                      ) : null}
                    </View>
                  ))}
                  {d.enrollments.length === 0 ? (
                    <Text className="px-1 font-body text-muted">Not enrolled in a team.</Text>
                  ) : null}
                </View>
              </Section>

              {/* Goals: a guardian cheers (and proposes for under-12s); a coach decides. */}
              <ProfileGoalsSection athleteId={d.athlete.id} />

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
                  accessibilityLabel={`I'm concerned about ${name}. Confidential, goes to the safeguarding lead`}
                >
                  <Icon as={MessageSquareWarning} size={16} color="danger" />
                  <Button.Label className="font-body-semibold">I'm concerned</Button.Label>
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
  const { athlete } = d;
  return (
    <View className="items-center gap-3 pt-2">
      <Avatar
        firstName={athlete.firstName}
        lastName={athlete.lastName}
        photoUrl={athlete.photoUrl}
        seed={athlete.id}
        size="xl"
      />
      <View className="items-center gap-0.5">
        <Title className="text-center">
          {athlete.firstName} {athlete.lastName}
        </Title>
        <Text className="font-body text-sm text-muted">Age {d.age}</Text>
      </View>
      <View className="flex-row flex-wrap justify-center gap-1.5">
        {d.enrollments.map((en) => {
          const role = SQUAD_ROLE[en.squadRole];
          return (
            <PressableFeedback
              key={en.id}
              accessibilityRole="button"
              accessibilityLabel={`Team ${en.team.name}${role ? `, ${role.label}` : ""}`}
              onPress={() => router.push({ pathname: "/teams/[id]", params: { id: en.team.id } })}
              className="flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5"
            >
              <Text className="font-body-semibold text-xs text-foreground">
                {en.jerseyNumber != null ? `#${en.jerseyNumber} · ` : ""}
                {en.team.name}
              </Text>
              {role ? <Text className="font-body text-xs text-muted">· {role.label}</Text> : null}
            </PressableFeedback>
          );
        })}
        {athlete.status === "suspended" ? <Pill label="Suspended" tone="danger" /> : null}
        {athlete.status === "archived" ? <Pill label="Archived" tone="neutral" /> : null}
        <EligibilityBadges eligibility={d.eligibility} alerts={d.documentAlerts} />
      </View>
      <View className="w-full">
        <AttendancePanel rate={d.attendanceRate} recent={d.recent} />
      </View>
    </View>
  );
}

function MedicalNote({ note }: { note: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`Medical note: ${note}`}
      className="flex-row gap-3 rounded-md border border-danger bg-danger-soft p-4"
    >
      <Icon as={HeartPulse} size={20} color="danger-soft-foreground" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-danger-soft-foreground">Medical note</Text>
        <Text className="font-body text-sm text-foreground">{note}</Text>
      </View>
    </View>
  );
}

function Recent({ d }: { d: AthleteDetail }) {
  if (!d.recent.length) return null;
  return (
    <Section title="Recent" pictogram="attendance">
      <View className="overflow-hidden rounded-md border border-border bg-surface">
        {d.recent.map((r, i) => {
          const t = sport(r.event.sportKey).terminology;
          const kind = r.event.kind === "match" ? t.event : t.training;
          const status = r.attendance ? ATTENDANCE[r.attendance] : null;
          return (
            <PressableFeedback
              key={r.event.id}
              accessibilityRole="button"
              accessibilityLabel={`${kind}, ${r.event.title}, ${dayLabel(r.event.startsAt)}, ${status?.label ?? "not recorded"}`}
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
                <Pill label="Cancelled" tone="danger" />
              ) : status ? (
                <Pill label={status.label} tone={status.tone} />
              ) : (
                <Pill label="Not recorded" />
              )}
            </PressableFeedback>
          );
        })}
      </View>
    </Section>
  );
}
