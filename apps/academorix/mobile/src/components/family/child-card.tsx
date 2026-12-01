import type { ChildSummary } from "@academorix/api";
import { router } from "expo-router";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { ProgrammeTag } from "@/src/components/brand/programme-tag";
import { SportSurface } from "@/src/components/brand/sport-surface";
import { MEMBERSHIP } from "@/src/components/status/status";
import { CountUp } from "@/src/components/ui/count-up";
import { leanSkew } from "@/src/components/ui/lean";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Face } from "@/src/components/ui/staff-avatar";
import { Eyebrow } from "@/src/components/ui/typography";
import { primarySportKey, sportTheme } from "@/src/functions/sport-theme.function";
import { useI18n } from "@/src/components/i18n/i18n";

/** A child at a glance: who, how old, which team(s), membership state and attendance. */
export function ChildCard({ child, width }: { child: ChildSummary; width?: number }) {
  const { t } = useI18n();
  const { athlete, age, enrollments, membership, attendanceRate } = child;
  const teams = enrollments.map((e) => e.team.name).join(" · ");
  const sports = [...new Set(enrollments.map((e) => e.sportKey))];
  const m = membership ? MEMBERSHIP[membership.status] : null;
  const pct = attendanceRate === null ? null : Math.round(attendanceRate);
  // Each child carries their own sport's surface (their first team's sport); palette unchanged.
  const theme = sportTheme(t, primarySportKey(enrollments));
  // The programme stripe and the attendance ring wear the child's first team's programme tone.
  const tone = programmeTone(sports[0]);
  const toneColour = useCSSVariable(tone.colorVar);
  const accent = useCSSVariable("--color-accent");
  const ringColour =
    typeof toneColour === "string" ? toneColour : typeof accent === "string" ? accent : "";
  return (
    <PressableScale
      testID={`home.child.${athlete.id}`}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.family.childCard.a11y", {
        name: `${athlete.firstName} ${athlete.lastName}`,
        age,
        teams: teams || t("mobile.family.childCard.noTeam"),
        hasMembership: m ? "yes" : "no",
        membership: m ? t(m.labelKey) : "",
        hasAttendance: pct !== null ? "yes" : "no",
        pct: pct ?? 0,
      })}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: athlete.id } })}
      style={width ? { width } : undefined}
      className="gap-3 overflow-hidden rounded-lg border border-border bg-surface py-4 pe-4 ps-6"
    >
      <SportSurface pattern={theme.pattern} opacity={0.6} />
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={`absolute inset-y-0 start-1.5 w-1.5 ${tone.stripe}`}
        style={{ transform: [{ skewX: leanSkew() }] }}
      />
      <View className="flex-row items-center gap-3">
        <Face
          kind="athlete"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          avatar={athlete.avatar}
          sportKey={sports[0]}
          size="lg"
        />
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-heading-semibold text-lg text-foreground">
            {athlete.firstName}
          </Text>
          <Text className="font-body text-sm text-muted">
            {t("mobile.family.childCard.age", { age })}
          </Text>
        </View>
      </View>
      <Text numberOfLines={1} className="font-body-medium text-sm text-foreground">
        {teams || t("mobile.family.childCard.noTeamYet")}
      </Text>
      {sports.length ? (
        <View className="flex-row flex-wrap gap-1.5">
          {sports.map((s) => (
            <ProgrammeTag key={s} sportKey={s} />
          ))}
        </View>
      ) : null}
      <View className="flex-row items-end justify-between">
        {m ? (
          <Pill label={t(m.labelKey)} tone={m.tone} />
        ) : (
          <Pill label={t("mobile.family.childCard.noMembership")} />
        )}
        {pct !== null ? (
          <View className="items-center gap-1">
            <ProgressRing
              value={pct}
              color={ringColour}
              size={64}
              label={t("mobile.header.attendance")}
              testID={`home.child.${athlete.id}.attendance`}
            >
              <View className="flex-row items-baseline">
                <CountUp value={pct} className="text-xl leading-6" />
                <Text className="font-body-bold text-xs text-muted">%</Text>
              </View>
            </ProgressRing>
            <Eyebrow>{t("mobile.header.attendance")}</Eyebrow>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}
