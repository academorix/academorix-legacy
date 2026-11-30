import { useMyRoles } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * Athlete (and guardians for their children): boards and lineups the coach shared, read-only. A
 * poster in the first board's programme opens the screen; each board or lineup is a stripe row in
 * its own programme with the kind and the athlete's role on the end side. Rows arrive in order.
 */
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
            <>
              <HeroPoster
                index={0}
                testID="myRole.poster"
                programme={roles[0]?.sportKey}
                eyebrow={t("mobile.myRole.sharedBy")}
                title={t("mobile.header.myRole")}
              />
              {roles.map((r, i) => (
                <Rise key={`${r.kind}:${r.id}:${r.athleteId}`} index={i + 1}>
                  <StripeRow
                    testID={`myRole.item.${r.id}`}
                    programme={programmeOf(r.sportKey)}
                    title={r.title}
                    subtitle={[r.team?.name, r.athleteName].filter(Boolean).join(" · ")}
                    accessibilityHint={t("mobile.myRole.hint")}
                    accessibilityLabel={
                      r.role
                        ? t("mobile.myRole.a11yWithRole", { title: r.title, role: r.role })
                        : t("mobile.myRole.a11yNoRole", { title: r.title })
                    }
                    onPress={() =>
                      router.push({
                        pathname: "/my-role/[id]",
                        params: { id: r.id, athleteId: r.athleteId },
                      })
                    }
                    trailing={
                      <View className="flex-row items-center gap-2">
                        <View className="items-end gap-1">
                          <Pill
                            label={
                              r.kind === "lineup"
                                ? t("mobile.myRole.lineup")
                                : t("mobile.myRole.board")
                            }
                          />
                          {r.role ? <Pill label={r.role} tone="accent" /> : null}
                        </View>
                        <Icon as={ChevronRight} mirror size={16} color="muted" />
                      </View>
                    }
                    {...(r.note
                      ? {
                          footer: (
                            <Text
                              numberOfLines={2}
                              className="font-body text-sm text-foreground"
                              maxFontSizeMultiplier={1.4}
                            >
                              {r.note}
                            </Text>
                          ),
                        }
                      : {})}
                  />
                </Rise>
              ))}
            </>
          )}
        </Screen>
      )}
    </QueryState>
  );
}
