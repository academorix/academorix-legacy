import { useAdminAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { RELATIONSHIP_KEY } from "@/components/athlete-profile/labels";
import { OpenInConsoleRow } from "@/components/staff/open-in-console-row";
import { RowGroup } from "@/components/safety/link-row";
import { Avatar } from "@/components/ui/avatar";
import { QueryState, usePullRefresh } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

/**
 * Staff athlete sheet (spec 054 D3): who the child is, their teams and guardians, and "Open in
 * console" for anything more. No medical notes, documents or contact details here: those stay
 * behind their own audited screens.
 */
export default function StaffAthleteSheet() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: Id<"athlete"> }>();
  const q = useAdminAthlete(id ?? null);
  const refresh = usePullRefresh(() => q.refetch());
  return (
    <ScrollView {...refresh} contentContainerClassName="gap-4 p-4" testID="staffAthlete.sheet">
      <QueryState query={q}>
        {(d) => {
          const teams = d.enrollments.filter((e) => e.endedOn === null).map((e) => e.team.name);
          return (
            <>
              <View className="flex-row items-center gap-3">
                <Avatar
                  firstName={d.athlete.firstName}
                  lastName={d.athlete.lastName}
                  role="athlete"
                  photoUrl={d.athlete.photoUrl}
                  seed={d.athlete.id}
                  avatar={d.athlete.avatar}
                />
                <View className="flex-1">
                  <Title>{`${d.athlete.firstName} ${d.athlete.lastName}`}</Title>
                  <Text className="font-body text-sm text-muted">
                    {[t("mobile.staff.athletes.age", { age: d.age }), ...teams].join(" · ")}
                  </Text>
                </View>
              </View>
              {d.guardians.length ? (
                <Section title={t("mobile.staff.athlete.guardians")}>
                  <RowGroup>
                    {d.guardians.map((g, n) => (
                      <View
                        key={g.user.id}
                        className={`px-4 py-3 ${n ? "border-t border-border" : ""}`}
                      >
                        <Text className="font-body-semibold text-base text-foreground">
                          {`${g.user.firstName} ${g.user.lastName}`}
                        </Text>
                        <Text className="font-body text-sm text-muted">
                          {t(RELATIONSHIP_KEY[g.relationship])}
                        </Text>
                      </View>
                    ))}
                  </RowGroup>
                </Section>
              ) : null}
              <RowGroup>
                <OpenInConsoleRow first target={{ kind: "athlete", id: d.athlete.id }} />
              </RowGroup>
            </>
          );
        }}
      </QueryState>
    </ScrollView>
  );
}
