import { useIncidents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { ClipboardList } from "lucide-react-native";

import { INCIDENT_KIND_KEYS } from "@/components/safety/domain-labels";
import { INCIDENT_STATUS } from "@/components/safety/labels";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { dayLabel, time } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/** Incident reports (optionally one child's), awaiting sign-off first. */
export default function IncidentsScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId?: Id<"athlete"> }>();
  const q = useIncidents(athleteId || undefined);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.incidents.title") }} />
      <QueryState query={q}>
        {(list) => {
          if (list.length === 0)
            return (
              <Empty
                icon={ClipboardList}
                title={t("mobile.safety.incidents.emptyTitle")}
                description={t("mobile.safety.incidents.emptyBody")}
              />
            );
          const awaiting = list.filter((i) => i.status === "awaiting_sign_off");
          const rest = list.filter((i) => i.status !== "awaiting_sign_off");
          const group = (items: typeof list) => (
            <RowGroup>
              {items.map((i, n) => {
                const st = INCIDENT_STATUS[i.status];
                return (
                  <LinkRow
                    key={i.id}
                    first={n === 0}
                    icon={ClipboardList}
                    title={`${t(INCIDENT_KIND_KEYS[i.kind])} · ${i.athleteName}`}
                    detail={`${dayLabel(i.occurredAt)} ${time(i.occurredAt)}${i.eventTitle ? ` · ${i.eventTitle}` : ""}${i.rtp && !i.rtp.status.cleared ? ` · ${t("mobile.safety.incidents.rtpInProgress")}` : ""}`}
                    trailing={
                      <Pill
                        label={
                          i.status === "awaiting_sign_off" && !i.canSignOff
                            ? t("mobile.safety.incidents.awaitingGuardian")
                            : t(st.labelKey)
                        }
                        tone={st.tone}
                      />
                    }
                    onPress={() =>
                      router.push({ pathname: "/safety/incident/[id]", params: { id: i.id } })
                    }
                  />
                );
              })}
            </RowGroup>
          );
          return (
            <Screen onRefresh={() => q.refetch()}>
              {awaiting.length ? (
                <Section title={t("mobile.safety.incidents.awaitingSection")}>
                  {group(awaiting)}
                </Section>
              ) : null}
              {rest.length ? (
                <Section title={t("mobile.safety.incidents.earlier")}>{group(rest)}</Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
