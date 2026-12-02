import type { GradingSessionRow } from "@academorix/api";
import { useGradings } from "@academorix/api/react";
import type { GradingSessionStatus } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { longDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * Gradings (row 2.34) for the teams the coach can read: planned first, then the latest held.
 * A grading is planned in the console; here the coach enters ready students and records each
 * result at the mat. Who may record is the server's answer (`canManage`). A tone pool opens the
 * screen (the first grading's programme); each grading is a stripe row in its programme.
 */
const GRADING_STATUS: Record<GradingSessionStatus, { key: AcademorixMessageKey; tone: Tone }> = {
  planned: { key: "mobile.gradings.status.planned", tone: "accent" },
  completed: { key: "mobile.gradings.status.completed", tone: "success" },
  cancelled: { key: "mobile.gradings.status.cancelled", tone: "neutral" },
};

export default function GradingsScreen() {
  const { t } = useI18n();
  const q = useGradings();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.gradings")}>
      {(rows) => {
        const planned = rows.filter((s) => s.status === "planned");
        const past = rows.filter((s) => s.status !== "planned");
        return (
          <Screen onRefresh={() => q.refetch()}>
            <Stack.Screen options={{ title: t("mobile.gradings.title") }} />
            <ToneGlow testID="gradings.glow" programme={rows[0]?.sportKey} />
            {rows.length === 0 ? (
              <Empty
                pictogram="class"
                title={t("mobile.gradings.emptyTitle")}
                description={t("mobile.gradings.emptyBody")}
              />
            ) : null}
            {planned.length ? (
              <Rise index={0}>
                <Section title={t("mobile.gradings.planned")} pictogram="schedule">
                  <List rows={planned} />
                </Section>
              </Rise>
            ) : null}
            {past.length ? (
              <Rise index={1}>
                <Section title={t("mobile.gradings.past")} pictogram="report">
                  <List rows={past} />
                </Section>
              </Rise>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}

function List({ rows }: { rows: readonly GradingSessionRow[] }) {
  const { t } = useI18n();
  return (
    <View className="gap-2.5">
      {rows.map((s) => (
        <StripeRow
          key={s.id}
          testID={`gradings.row.${s.id}`}
          programme={programmeOf(s.sportKey)}
          title={memberText(s.title)}
          subtitle={memberText(
            `${s.teamName} · ${longDate(s.heldOn)}\n${t("mobile.gradings.tally", {
              passed: s.tally.passed,
              students: s.tally.candidates,
            })}`,
          )}
          subtitleLines={2}
          accessibilityLabel={t("mobile.gradings.rowA11y", {
            title: s.title,
            team: s.teamName,
            date: longDate(s.heldOn),
            status: t(GRADING_STATUS[s.status].key),
          })}
          onPress={() =>
            router.push({
              pathname: "/development/gradings/[gradingId]",
              params: { gradingId: s.id },
            })
          }
          trailing={
            <View className="flex-row items-center gap-2">
              <Pill label={t(GRADING_STATUS[s.status].key)} tone={GRADING_STATUS[s.status].tone} />
              <Icon as={ChevronRight} mirror size={16} color="muted" />
            </View>
          }
        />
      ))}
    </View>
  );
}
