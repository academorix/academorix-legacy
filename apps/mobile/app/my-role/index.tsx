import { useMyRoles } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { Empty } from "@/components/ui/empty";
import { Heading } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

/** Athlete (and guardians for their children): boards and lineups the coach shared, read-only. */
export default function MyRolesScreen() {
  const { t } = useI18n();
  const q = useMyRoles();
  return (
    <QueryState query={q}>
      {(roles) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: t("mobile.header.myRole") }} />
          {!roles.length ? (
            <Empty
              pictogram="coach"
              title={t("mobile.myRole.emptyTitle")}
              description={t("mobile.myRole.emptyDesc")}
            />
          ) : (
            roles.map((r) => (
              <Pressable
                key={`${r.kind}:${r.id}:${r.athleteId}`}
                accessibilityHint={t("mobile.myRole.hint")}
                accessibilityLabel={
                  r.role
                    ? t("mobile.myRole.a11yWithRole", { title: r.title, role: r.role })
                    : t("mobile.myRole.a11yNoRole", { title: r.title })
                }
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: "/my-role/[id]",
                    params: { id: r.id, athleteId: r.athleteId },
                  })
                }
              >
                <Card className="gap-2">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Pill
                      label={
                        r.kind === "lineup" ? t("mobile.myRole.lineup") : t("mobile.myRole.board")
                      }
                    />
                    {r.role ? <Pill label={r.role} tone="accent" /> : null}
                    {r.team ? (
                      <Text className="font-body text-xs text-muted">{r.team.name}</Text>
                    ) : null}
                  </View>
                  <Heading className="text-base">{r.title}</Heading>
                  {r.note ? (
                    <Text className="font-body text-foreground" numberOfLines={2}>
                      {r.note}
                    </Text>
                  ) : null}
                  <Text className="font-body text-xs text-muted">{r.athleteName}</Text>
                </Card>
              </Pressable>
            ))
          )}
        </Screen>
      )}
    </QueryState>
  );
}
