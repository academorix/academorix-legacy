import type { GradingSessionRow } from "@academorix/api";
import { useGradings } from "@academorix/api/react";
import type { GradingSessionStatus } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

/**
 * Gradings (row 2.34) for the teams the coach can read: planned first, then the latest held.
 * A grading is planned in the console; here the coach enters ready students and records each
 * result at the mat. Who may record is the server's answer (`canManage`).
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
    <QueryState query={q}>
      {(rows) => {
        const planned = rows.filter((s) => s.status === "planned");
        const past = rows.filter((s) => s.status !== "planned");
        return (
          <Screen onRefresh={() => q.refetch()}>
            <Stack.Screen options={{ title: t("mobile.gradings.title") }} />
            {rows.length === 0 ? (
              <Empty
                pictogram="class"
                title={t("mobile.gradings.emptyTitle")}
                description={t("mobile.gradings.emptyBody")}
              />
            ) : null}
            {planned.length ? (
              <Section title={t("mobile.gradings.planned")} pictogram="schedule">
                <List rows={planned} />
              </Section>
            ) : null}
            {past.length ? (
              <Section title={t("mobile.gradings.past")} pictogram="report">
                <List rows={past} />
              </Section>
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
    <View className="overflow-hidden rounded-md border border-border bg-surface">
      {rows.map((s, i) => (
        <PressableFeedback
          key={s.id}
          accessibilityRole="button"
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
          className={`flex-row items-center gap-3 px-4 py-3 ${i === 0 ? "" : "border-t border-border"}`}
        >
          <View className="flex-1 gap-0.5">
            <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
              {s.title}
            </Text>
            <Text numberOfLines={1} className="font-body text-xs text-muted">
              {s.teamName} · {longDate(s.heldOn)}
            </Text>
            <Text className="font-body text-xs text-muted">
              {t("mobile.gradings.tally", {
                passed: s.tally.passed,
                students: s.tally.candidates,
              })}
            </Text>
          </View>
          <Pill label={t(GRADING_STATUS[s.status].key)} tone={GRADING_STATUS[s.status].tone} />
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableFeedback>
      ))}
    </View>
  );
}
