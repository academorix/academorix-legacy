import { useMyRoles } from "@academorix/api/react";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { useRouteOn } from "@/lib/modules";

/** Coach Studio: not offered (nor fetched) where its module is off in this environment. */
export function MyRoleSection() {
  return useRouteOn("/my-role") ? <MyRoleSectionBody /> : null;
}

/** Home-screen teaser for "My role": the latest shared boards / lineups the athlete is in. */
function MyRoleSectionBody() {
  const roles = useMyRoles();
  const list = roles.data ?? [];
  if (!list.length) return null;
  return (
    <Section
      title="My role"
      pictogram="coach"
      action="See all"
      onAction={() => router.push("/my-role")}
    >
      {list.slice(0, 2).map((r) => (
        <Pressable
          key={`${r.kind}:${r.id}:${r.athleteId}`}
          accessibilityLabel={`${r.title}${r.role ? `, your role ${r.role}` : ""}`}
          accessibilityRole="button"
          onPress={() =>
            router.push({ pathname: "/my-role/[id]", params: { id: r.id, athleteId: r.athleteId } })
          }
        >
          <Card className="gap-1">
            <View className="flex-row items-center gap-2">
              {r.role ? <Pill label={r.role} tone="accent" /> : null}
              <Text className="flex-1 font-body-semibold text-foreground" numberOfLines={1}>
                {r.title}
              </Text>
            </View>
            {r.note ? (
              <Text className="font-body text-sm text-muted" numberOfLines={2}>
                {r.note}
              </Text>
            ) : null}
          </Card>
        </Pressable>
      ))}
    </Section>
  );
}
