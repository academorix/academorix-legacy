import { useMyCases } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { LifeBuoy, Plus } from "lucide-react-native";
import { Text, View } from "react-native";

import { CaseRow } from "@/src/components/safety/case-row";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

/** Help requests the family raised — billing questions, session quality, facilities… */
export default function Cases() {
  const { t } = useI18n();
  const q = useMyCases();
  const openNew = () => router.push("/cases/new");
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.getHelp") }} />
      <QueryState query={q} title={t("mobile.queryState.title.cases")}>
        {(cases) => {
          const open = cases.filter((c) => c.status !== "resolved" && c.status !== "closed");
          const done = cases.filter((c) => c.status === "resolved" || c.status === "closed");
          const list = (items: typeof cases) => (
            <View className="gap-3">
              {items.map((c) => (
                <CaseRow key={c.id} item={c} />
              ))}
            </View>
          );
          return (
            <Screen testID="cases.root" onRefresh={() => q.refetch()}>
              <Card className="gap-3">
                <View className="flex-row items-center gap-3">
                  <Icon as={LifeBuoy} size={22} color="muted" />
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {t("mobile.cases.intro")}
                  </Text>
                </View>
                <Button
                  testID="cases.ask"
                  onPress={openNew}
                  accessibilityLabel={t("mobile.cases.ask")}
                >
                  <Icon as={Plus} size={18} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.cases.ask")}
                  </Button.Label>
                </Button>
              </Card>
              {cases.length === 0 ? (
                <Empty
                  calm
                  compact
                  illustration="empty-inbox"
                  testID="cases.empty"
                  title={t("mobile.cases.empty.title")}
                  description={t("mobile.cases.empty.description")}
                />
              ) : null}
              {open.length > 0 ? (
                <Section title={t("mobile.labels.case.open")}>{list(open)}</Section>
              ) : null}
              {done.length > 0 ? (
                <Section title={t("mobile.labels.case.resolved")}>{list(done)}</Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
