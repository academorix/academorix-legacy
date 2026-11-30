import type { AdminAthleteDetail } from "@academorix/api";
import { View, Text } from "react-native";
import { useCSSVariable } from "uniwind";

import { RELATIONSHIP_KEY } from "@/src/components/athlete-profile/labels";
import { programmeTone } from "@/src/components/brand/programme-tone";
import { OpenInConsoleRow } from "@/src/components/staff/open-in-console-row";
import { RowGroup } from "@/src/components/safety/link-row";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Pill } from "@/src/components/ui/pill";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * The staff athlete sheet's body (board MobileStaffToday frame 8): the poster in the first team's
 * programme tone with the child's drawn character, their status in words, attendance as a ring
 * that fills once, the teams they are in as stripe rows, their guardians' names and the way into
 * the console for anything more. Deliberately no medical notes, no documents and no contact
 * details: those stay behind their own audited screens. All words and faces are what the server
 * returned for the caller's grants.
 */
export function AthleteProfile({ d }: { d: AdminAthleteDetail }) {
  const { t } = useI18n();
  const { athlete } = d;
  const active = d.enrollments.filter((e) => e.endedOn === null);
  const first = active[0] ?? d.enrollments[0];
  const tone = programmeTone(first?.sportKey);
  const toneColour = useCSSVariable(tone.colorVar);
  const accent = useCSSVariable("--color-accent");
  const ring =
    typeof toneColour === "string" ? toneColour : typeof accent === "string" ? accent : "";
  const rate = d.attendance.rate === null ? null : Math.round(d.attendance.rate);
  const eyebrow = first
    ? `${first.team.name} · ${t("mobile.staff.athletes.age", { age: d.age })}`
    : t("mobile.staff.athletes.age", { age: d.age });
  const suspended = athlete.status === "suspended";
  const archived = athlete.status === "archived";
  return (
    <View className="gap-4">
      <Rise index={0}>
        <HeroPoster
          testID="staffAthlete.poster"
          programme={first?.sportKey}
          eyebrow={eyebrow}
          title={`${athlete.firstName} ${athlete.lastName}`}
          cutout={
            <Face
              kind="athlete"
              size="lg"
              firstName={athlete.firstName}
              lastName={athlete.lastName}
              seed={athlete.id}
              avatar={athlete.avatar}
              sportKey={first?.sportKey}
              photoUrl={athlete.photoUrl}
            />
          }
        />
      </Rise>
      {suspended || archived || rate !== null ? (
        <Rise index={1}>
          <View className="flex-row flex-wrap items-center gap-3">
            {rate !== null ? (
              <ProgressRing
                testID="staffAthlete.attendance"
                value={rate}
                color={ring}
                size={64}
                label={t("mobile.viz.attendance")}
              />
            ) : null}
            {suspended ? <Pill label={t("mobile.players.detail.suspended")} tone="danger" /> : null}
            {archived ? <Pill label={t("mobile.players.detail.archived")} tone="neutral" /> : null}
            {rate !== null ? (
              <Text className="font-body text-sm text-muted">{t("mobile.viz.attendance")}</Text>
            ) : null}
          </View>
        </Rise>
      ) : null}
      {active.length ? (
        <Rise index={2}>
          <Section title={t("mobile.athleteProfile.teams.title")} pictogram="athlete">
            <View className="gap-2">
              {active.map((e) => (
                <StripeRow
                  key={e.id}
                  testID={`staffAthlete.team.${e.id}`}
                  programme={programmeOf(e.sportKey)}
                  title={e.team.name}
                  subtitle={e.team.ageGroup}
                />
              ))}
            </View>
          </Section>
        </Rise>
      ) : null}
      {d.guardians.length ? (
        <Rise index={3}>
          <Section title={t("mobile.staff.athlete.guardians")} pictogram="guardian">
            <RowGroup>
              {d.guardians.map((g, n) => (
                <View
                  key={g.user.id}
                  accessible
                  accessibilityLabel={`${g.user.firstName} ${g.user.lastName}, ${t(RELATIONSHIP_KEY[g.relationship])}`}
                  className={`min-h-14 flex-row items-center gap-3 px-4 py-2.5 ${n ? "border-t border-border" : ""}`}
                >
                  <Face
                    kind="guardian"
                    size="base"
                    firstName={g.user.firstName}
                    lastName={g.user.lastName}
                    seed={g.user.id}
                  />
                  <View className="min-w-0 flex-1">
                    <Text className="font-body-semibold text-base text-foreground">
                      {`${g.user.firstName} ${g.user.lastName}`}
                    </Text>
                    <Text className="font-body text-sm text-muted">
                      {t(RELATIONSHIP_KEY[g.relationship])}
                    </Text>
                  </View>
                </View>
              ))}
            </RowGroup>
          </Section>
        </Rise>
      ) : null}
      <Rise index={4}>
        <RowGroup>
          <OpenInConsoleRow first target={{ kind: "athlete", id: athlete.id }} />
        </RowGroup>
      </Rise>
    </View>
  );
}
