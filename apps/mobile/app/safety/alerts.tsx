import { useMyEmergencyAlerts } from "@academorix/api/react";
import { Stack } from "expo-router";
import { View } from "react-native";

import { EmergencyAlertCard } from "@/src/components/safety/emergency-alert-card";
import { Empty } from "@/src/components/ui/empty";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

/** Emergency alerts for my children's sessions — each open one asks "I'm safe" / "Need help". */
export default function AlertsScreen() {
  const { t } = useI18n();
  const q = useMyEmergencyAlerts();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.alerts.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.alerts")}>
        {(alerts) => {
          if (alerts.length === 0)
            return (
              <Empty
                calm
                illustration="welcome-safety"
                testID="alerts.empty"
                title={t("mobile.safety.alerts.emptyTitle")}
                description={t("mobile.safety.alerts.emptyBody")}
              />
            );
          const open = alerts.filter((a) => !a.closedAt);
          const closed = alerts.filter((a) => a.closedAt);
          return (
            <Screen testID="alerts.list" onRefresh={() => q.refetch()}>
              {open.length ? (
                <Section title={t("mobile.labels.case.open")}>
                  <View className="gap-3">
                    {open.map((a) => (
                      <EmergencyAlertCard key={a.id} alert={a} />
                    ))}
                  </View>
                </Section>
              ) : null}
              {closed.length ? (
                <Section title={t("mobile.labels.case.closed")}>
                  <View className="gap-3">
                    {closed.map((a) => (
                      <EmergencyAlertCard key={a.id} alert={a} />
                    ))}
                  </View>
                </Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
