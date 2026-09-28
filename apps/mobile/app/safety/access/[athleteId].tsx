import { useAccessLog } from "@academorix/api/react";
import { ACCESS_RESOURCE_LABELS, type Id, type Role } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Eye } from "lucide-react-native";
import { Text, View } from "react-native";

import { splitName } from "@/components/safety/labels";
import { Avatar } from "@/components/ui/avatar";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { dayLabel, relativeFromNow, time } from "@/lib/format";

const ROLE_LABEL: Partial<Record<Role, string>> = {
  owner: "Academy owner",
  admin: "Admin",
  branch_manager: "Branch manager",
  head_coach: "Head coach",
  coach: "Coach",
  medical: "Medical staff",
  parent_guardian: "Guardian",
  front_desk: "Front desk",
  finance: "Finance",
};
const roleLabel = (r: Role) => ROLE_LABEL[r] ?? r.replace(/_/g, " ");

const ACTION: Record<string, string> = { view: "Viewed", edit: "Edited", export: "Exported" };

/** "Who viewed my child's data": a summary by person, then every entry with its reason. */
export default function AccessLogScreen() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useAccessLog(athleteId);
  return (
    <>
      <Stack.Screen options={{ title: "Who viewed" }} />
      <QueryState query={q}>
        {(d) =>
          d.entries.length === 0 ? (
            <Empty
              icon={Eye}
              title="No views yet"
              description={`Nobody at the academy has opened ${d.athleteName}'s protected data.`}
            />
          ) : (
            <Screen onRefresh={() => q.refetch()}>
              <Text className="px-1 font-body text-sm text-muted">
                Every time staff open {d.athleteName.split(" ")[0]}'s profile, medical card, photos
                or documents, it's logged here with the reason.
              </Text>

              <Section title="By person">
                <View className="gap-2">
                  {d.summary.map((s) => {
                    const { firstName, lastName } = splitName(s.actorName);
                    return (
                      <Card key={s.actorUserId} className="flex-row items-start gap-3">
                        <Avatar
                          firstName={firstName}
                          lastName={lastName}
                          size="sm"
                          seed={s.actorUserId}
                        />
                        <View className="flex-1 gap-1">
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="font-body-semibold text-base text-foreground">
                              {s.actorName}
                            </Text>
                            <Text className="font-body-semibold text-sm text-foreground">
                              {s.count} view{s.count === 1 ? "" : "s"}
                            </Text>
                          </View>
                          <Text className="font-body text-xs text-muted">
                            {roleLabel(s.actorRole)} · last {relativeFromNow(s.lastAt)}
                          </Text>
                          <View className="flex-row flex-wrap gap-1.5 pt-1">
                            {s.resources.map((r) => (
                              <Pill key={r} label={ACCESS_RESOURCE_LABELS[r]} tone="neutral" />
                            ))}
                          </View>
                        </View>
                      </Card>
                    );
                  })}
                </View>
              </Section>

              <Section title="Every view">
                <View className="overflow-hidden rounded-md border border-border bg-surface">
                  {d.entries.map((e, i) => (
                    <View
                      key={e.id}
                      accessible
                      accessibilityLabel={`${e.actorName}, ${roleLabel(e.actorRole)}, ${ACTION[e.action] ?? e.action} ${ACCESS_RESOURCE_LABELS[e.resource]}, ${dayLabel(e.at)} at ${time(e.at)}. Reason: ${e.reason}`}
                      className={`gap-0.5 px-4 py-3 ${i ? "border-t border-border" : ""}`}
                    >
                      <View className="flex-row items-baseline justify-between gap-2">
                        <Text className="flex-1 font-body-semibold text-sm text-foreground">
                          {e.actorName} · {ACTION[e.action] ?? e.action}{" "}
                          {ACCESS_RESOURCE_LABELS[e.resource].toLowerCase()}
                        </Text>
                        <Text
                          className="font-body text-xs text-muted"
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {dayLabel(e.at)} {time(e.at)}
                        </Text>
                      </View>
                      <Text className="font-body text-xs text-muted">{roleLabel(e.actorRole)}</Text>
                      <Text className="font-body text-sm text-foreground">Reason: {e.reason}</Text>
                    </View>
                  ))}
                </View>
              </Section>
            </Screen>
          )
        }
      </QueryState>
    </>
  );
}
