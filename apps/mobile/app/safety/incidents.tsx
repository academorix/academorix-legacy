import { useIncidents } from "@academorix/api/react";
import { INCIDENT_KIND_LABELS, type Id } from "@academorix/domain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { ClipboardList } from "lucide-react-native";

import { INCIDENT_STATUS } from "@/components/safety/labels";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { dayLabel, time } from "@/lib/format";

/** Incident reports (optionally one child's), awaiting sign-off first. */
export default function IncidentsScreen() {
  const { athleteId } = useLocalSearchParams<{ athleteId?: Id<"athlete"> }>();
  const q = useIncidents(athleteId || undefined);
  return (
    <>
      <Stack.Screen options={{ title: "Incidents" }} />
      <QueryState query={q}>
        {(list) => {
          if (list.length === 0)
            return (
              <Empty
                icon={ClipboardList}
                title="No incidents"
                description="Nothing has been reported. That's how we like it."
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
                    title={`${INCIDENT_KIND_LABELS[i.kind]} · ${i.athleteName}`}
                    detail={`${dayLabel(i.occurredAt)} ${time(i.occurredAt)}${i.eventTitle ? ` · ${i.eventTitle}` : ""}${i.rtp && !i.rtp.status.cleared ? " · return to play in progress" : ""}`}
                    trailing={
                      <Pill
                        label={
                          i.status === "awaiting_sign_off" && !i.canSignOff
                            ? "Awaiting guardian"
                            : st.label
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
                <Section title="Awaiting sign-off">{group(awaiting)}</Section>
              ) : null}
              {rest.length ? <Section title="Earlier">{group(rest)}</Section> : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
