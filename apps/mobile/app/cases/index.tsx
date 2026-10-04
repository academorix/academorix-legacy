import { useMyCases } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { LifeBuoy, MessageCircle, Plus } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { CASE_STATUS } from "@/components/commerce/labels";
import { NavRow, RowDivider } from "@/components/commerce/rows";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { CASE_CATEGORY_KEY } from "@/lib/link-case-labels";

/** Help requests the family raised — billing questions, session quality, facilities… */
export default function Cases() {
  const { t } = useI18n();
  const q = useMyCases();
  const openNew = () => router.push("/cases/new");
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.getHelp") }} />
      <QueryState query={q}>
        {(cases) => {
          const open = cases.filter((c) => c.status !== "resolved" && c.status !== "closed");
          const done = cases.filter((c) => c.status === "resolved" || c.status === "closed");
          const list = (items: typeof cases) => (
            <Card className="p-0">
              {items.map((c, i) => (
                <Fragment key={c.id}>
                  {i > 0 ? <RowDivider /> : null}
                  <NavRow
                    icon={MessageCircle}
                    title={c.subject}
                    detail={`${c.number} · ${t(CASE_CATEGORY_KEY[c.category])} · ${shortDate(c.openedAt)}`}
                    trailing={
                      <Pill
                        label={t(CASE_STATUS[c.status].labelKey)}
                        tone={CASE_STATUS[c.status].tone}
                      />
                    }
                    onPress={() => router.push({ pathname: "/cases/[id]", params: { id: c.id } })}
                    accessibilityLabel={`${c.subject}, ${c.number}, ${t(CASE_STATUS[c.status].labelKey)}`}
                  />
                </Fragment>
              ))}
            </Card>
          );
          return (
            <Screen onRefresh={() => q.refetch()}>
              <Card className="gap-3">
                <View className="flex-row items-center gap-3">
                  <Icon as={LifeBuoy} size={22} color="muted" />
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {t("mobile.cases.intro")}
                  </Text>
                </View>
                <Button onPress={openNew} accessibilityLabel={t("mobile.cases.ask")}>
                  <Icon as={Plus} size={18} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.cases.ask")}
                  </Button.Label>
                </Button>
              </Card>
              {cases.length === 0 ? (
                <Empty
                  icon={MessageCircle}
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
