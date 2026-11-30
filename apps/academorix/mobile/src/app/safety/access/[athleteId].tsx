import { useAccessLog } from "@academorix/api/react";
import { avatarRoleFor, type AccessResource, type Id, type Role } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { Face } from "@/src/components/ui/staff-avatar";
import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { dayLabel, relativeFromNow, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey, T } from "@/src/types/message.type";

const ROLE_KEYS: Partial<Record<Role, AcademorixMessageKey>> = {
  owner: "mobile.safety.access.role.owner",
  admin: "mobile.safety.access.role.admin",
  branch_manager: "mobile.safety.access.role.branchManager",
  head_coach: "mobile.safety.access.role.headCoach",
  coach: "mobile.safety.access.role.coach",
  medical: "mobile.safety.access.role.medical",
  parent_guardian: "mobile.safety.access.role.guardian",
  front_desk: "mobile.safety.access.role.frontDesk",
  finance: "mobile.safety.access.role.finance",
};
const roleLabel = (t: T, r: Role) => {
  const key = ROLE_KEYS[r];
  return key ? t(key) : r.replace(/_/g, " ");
};

const ACTION_KEYS: Record<string, AcademorixMessageKey> = {
  view: "mobile.safety.access.action.view",
  edit: "mobile.safety.access.action.edit",
  export: "mobile.safety.access.action.export",
};
const actionLabel = (t: T, a: string) => {
  const key = ACTION_KEYS[a];
  return key ? t(key) : a;
};

const RESOURCE_KEYS: Record<AccessResource, AcademorixMessageKey> = {
  profile: "mobile.safety.access.resource.profile",
  medical_card: "mobile.safety.access.resource.medicalCard",
  photos: "mobile.safety.access.resource.photos",
  documents: "mobile.safety.access.resource.documents",
  incident: "mobile.safety.access.resource.incident",
  safeguarding_case: "mobile.safety.access.resource.safeguardingCase",
  ai_draft: "mobile.safety.access.resource.aiDraft",
  video_match: "mobile.safety.access.resource.videoMatch",
};

/** "Who viewed my child's data": a summary by person, then every entry with its reason. */
export default function AccessLogScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useAccessLog(athleteId);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.access.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.access")}>
        {(d) =>
          d.entries.length === 0 ? (
            <Empty
              calm
              illustration="security"
              testID="access.empty"
              title={t("mobile.safety.access.emptyTitle")}
              description={t("mobile.safety.access.emptyBody", { name: d.athleteName })}
            />
          ) : (
            <Screen onRefresh={() => q.refetch()}>
              <Text className="px-1 font-body text-sm text-muted">
                {t("mobile.safety.access.intro", { name: d.athleteName.split(" ")[0] ?? "" })}
              </Text>

              <Section title={t("mobile.safety.access.byPerson")}>
                <View className="gap-2">
                  {d.summary.map((s) => {
                    const { firstName, lastName } = splitName(s.actorName);
                    return (
                      <Card key={s.actorUserId} className="flex-row items-start gap-3">
                        <Face
                          kind="staff"
                          userId={s.actorUserId}
                          role={avatarRoleFor(s.actorRole)}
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
                              {t("mobile.safety.access.viewCount", { count: s.count })}
                            </Text>
                          </View>
                          <Text className="font-body text-xs text-muted">
                            {t("mobile.safety.access.roleLast", {
                              role: roleLabel(t, s.actorRole),
                              when: relativeFromNow(s.lastAt),
                            })}
                          </Text>
                          <View className="flex-row flex-wrap gap-1.5 pt-1">
                            {s.resources.map((r) => (
                              <Pill key={r} rowHeight label={t(RESOURCE_KEYS[r])} tone="neutral" />
                            ))}
                          </View>
                        </View>
                      </Card>
                    );
                  })}
                </View>
              </Section>

              <Section title={t("mobile.safety.access.everyView")}>
                <View className="overflow-hidden rounded-md border border-border bg-surface">
                  {d.entries.map((e, i) => (
                    <View
                      key={e.id}
                      accessible
                      accessibilityLabel={t("mobile.safety.access.entryA11y", {
                        actor: e.actorName,
                        role: roleLabel(t, e.actorRole),
                        action: actionLabel(t, e.action),
                        resource: t(RESOURCE_KEYS[e.resource]),
                        day: dayLabel(e.at),
                        time: time(e.at),
                        reason: e.reason,
                      })}
                      className={`gap-0.5 px-4 py-3 ${i ? "border-t border-border" : ""}`}
                    >
                      <View className="flex-row items-baseline justify-between gap-2">
                        <Text className="flex-1 font-body-semibold text-sm text-foreground">
                          {t("mobile.safety.access.entryTitle", {
                            actor: e.actorName,
                            action: actionLabel(t, e.action),
                            resource: t(RESOURCE_KEYS[e.resource]).toLowerCase(),
                          })}
                        </Text>
                        <Text
                          className="font-body text-xs text-muted"
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {dayLabel(e.at)} {time(e.at)}
                        </Text>
                      </View>
                      <Text className="font-body text-xs text-muted">
                        {roleLabel(t, e.actorRole)}
                      </Text>
                      <Text className="font-body text-sm text-foreground">
                        {t("mobile.safety.access.reason", { reason: e.reason })}
                      </Text>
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
