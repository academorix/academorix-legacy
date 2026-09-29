import { useMyCases } from "@academorix/api/react";
import { CASE_CATEGORY_LABELS } from "@academorix/domain";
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

/** Help requests the family raised — billing questions, session quality, facilities… */
export default function Cases() {
  const q = useMyCases();
  const openNew = () => router.push("/cases/new");
  return (
    <>
      <Stack.Screen options={{ title: "Get help" }} />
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
                    detail={`${c.number} · ${CASE_CATEGORY_LABELS[c.category]} · ${shortDate(c.openedAt)}`}
                    trailing={
                      <Pill label={CASE_STATUS[c.status].label} tone={CASE_STATUS[c.status].tone} />
                    }
                    onPress={() => router.push({ pathname: "/cases/[id]", params: { id: c.id } })}
                    accessibilityLabel={`${c.subject}, ${c.number}, ${CASE_STATUS[c.status].label}`}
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
                    Something not right? Tell the academy — a real person replies, usually within a
                    few days.
                  </Text>
                </View>
                <Button onPress={openNew} accessibilityLabel="Ask for help">
                  <Icon as={Plus} size={18} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">Ask for help</Button.Label>
                </Button>
              </Card>
              {cases.length === 0 ? (
                <Empty
                  icon={MessageCircle}
                  title="No requests yet"
                  description="Anything you raise shows up here with its replies."
                />
              ) : null}
              {open.length > 0 ? <Section title="Open">{list(open)}</Section> : null}
              {done.length > 0 ? <Section title="Resolved">{list(done)}</Section> : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
