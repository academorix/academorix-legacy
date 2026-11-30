import { useAdminRegistration } from "@academorix/api/react";
import type { RegistrationId, RegistrationStatus } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { OpenInConsoleRow } from "@/src/components/staff/open-in-console-row";
import { RowGroup } from "@/src/components/safety/link-row";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const STATUS: Record<RegistrationStatus, { key: AcademorixMessageKey; tone: Tone }> = {
  submitted: { key: "mobile.enrollment.status.submitted", tone: "info" },
  in_review: { key: "mobile.enrollment.status.in_review", tone: "warning" },
  accepted: { key: "mobile.enrollment.status.accepted", tone: "success" },
  waitlisted: { key: "mobile.enrollment.status.waitlisted", tone: "neutral" },
  declined: { key: "mobile.enrollment.status.declined", tone: "danger" },
  withdrawn: { key: "mobile.enrollment.status.withdrawn", tone: "neutral" },
};

/**
 * Staff registration sheet (spec 054 B5, row 15.12): where a `registration_submitted` push lands.
 * Who asked, for which programme and team, and when — then "Open in console" to review and place
 * (placing stays in the console, decision D9: registration never runs offline on the phone). No
 * medical notes, contact details or form answers here. `registrations.review` is checked by the
 * server; anyone else gets "not available".
 */
export default function StaffRegistrationSheet() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: RegistrationId }>();
  const q = useAdminRegistration(id);
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.staff.registration.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.6, 1],
          sheetGrabberVisible: true,
        }}
      />
      <Screen
        onRefresh={() => q.refetch()}
        contentClassName="gap-4"
        testID="staffRegistration.sheet"
      >
        <QueryState query={q}>
          {({ registration: r }) => {
            const status = STATUS[r.status];
            return (
              <View className="-mx-4 gap-4 px-4">
                <ToneGlow programme={r.sportKey} height={220} testID="staffRegistration.glow" />
                <View className="flex-row items-center gap-3">
                  {/* A child not yet placed has no athlete id: the registration's public id picks the
                      default cast character (never initials, never the name). */}
                  <Face
                    kind="athlete"
                    size="lg"
                    firstName={r.child.firstName}
                    lastName={r.child.lastName}
                    sportKey={r.sportKey}
                    seed={r.id}
                  />
                  <View className="min-w-0 flex-1 gap-1">
                    <Title>{`${r.child.firstName} ${r.child.lastName}`}</Title>
                    <Text className="font-body text-sm text-muted">
                      {t("mobile.staff.registration.meta", {
                        age: r.age,
                        date: shortDate(r.submittedAt),
                      })}
                    </Text>
                    <View className="flex-row flex-wrap gap-2 pt-1">
                      <Pill label={t(status.key)} tone={status.tone} />
                    </View>
                  </View>
                </View>
                <Card className="gap-3">
                  <Fact
                    label={t("mobile.staff.registration.programme")}
                    value={localizedSport(t, r.sportKey).name}
                  />
                  <Fact
                    label={t("mobile.staff.registration.team")}
                    value={r.preferredTeamName ?? t("mobile.staff.registration.anyTeam")}
                  />
                  <Fact
                    label={t("mobile.staff.registration.guardian")}
                    value={`${r.guardian.firstName} ${r.guardian.lastName}`}
                  />
                </Card>
                <Text className="font-body text-sm text-muted">
                  {t("mobile.staff.registration.hint")}
                </Text>
                <RowGroup>
                  <OpenInConsoleRow first target={{ kind: "registration", id: r.id }} />
                </RowGroup>
              </View>
            );
          }}
        </QueryState>
      </Screen>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} className="gap-0.5">
      <Text className="font-body text-xs uppercase text-muted">{label}</Text>
      <Text className="font-body-semibold text-base text-foreground">{value}</Text>
    </View>
  );
}
