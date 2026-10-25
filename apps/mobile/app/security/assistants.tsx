import { useAssistantConnections, useRevokeAssistantConnection } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { Button, ListGroup } from "heroui-native";
import { Bot, Share2, Trash2 } from "lucide-react-native";
import { Alert, Pressable, Share, Text, View } from "react-native";

import { toastSuccess } from "@/components/commerce/feedback";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Settings → AI assistants (ACA-518): the assistants (Claude, ChatGPT, …) this person connected
 * to the billing tools in the active academy — disconnect one (its access stops at once) — and
 * how to connect one: paste the connector address into the assistant, which then opens the
 * consent page in the browser.
 */
export default function AssistantsScreen() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const list = useAssistantConnections();
  const revoke = useRevokeAssistantConnection();

  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));

  function disconnect(id: string, name: string) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      t("assistantConnect.disconnectNamed", { name }),
      t("assistantConnect.disconnectBody"),
      [
        { text: t("auth.security.cancel"), style: "cancel" },
        {
          text: t("assistantConnect.disconnect"),
          style: "destructive",
          onPress: () =>
            revoke.mutate(
              { id },
              {
                onSuccess: () => toastSuccess(toast, t("assistantConnect.disconnected")),
                onError: () => toast.show({ variant: "danger", label: t("auth.security.error") }),
              },
            ),
        },
      ],
    );
  }

  return (
    <Screen contentClassName="gap-6" onRefresh={() => list.refetch()}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("assistantConnect.body")}
      </Text>
      <QueryState query={list}>
        {(data) => (
          <>
            <View className="gap-3">
              <Eyebrow className="px-1">{t("assistantConnect.title")}</Eyebrow>
              {data.connections.length === 0 ? (
                <Text className="px-1 font-body text-sm text-muted">
                  {t("assistantConnect.none")}
                </Text>
              ) : (
                <ListGroup className="rounded-md">
                  {data.connections.map((c) => (
                    <ListGroup.Item key={c.id} accessible={false}>
                      <ListGroup.ItemPrefix>
                        <Icon as={Bot} size={22} color="accent" />
                      </ListGroup.ItemPrefix>
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold">
                          {c.clientName}
                        </ListGroup.ItemTitle>
                        <ListGroup.ItemDescription className="font-body">
                          {c.lastUsedAt
                            ? t("assistantConnect.lastUsed", { date: date(c.lastUsedAt) })
                            : t("assistantConnect.connectedOn", { date: date(c.connectedAt) })}
                        </ListGroup.ItemDescription>
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("assistantConnect.disconnectNamed", {
                            name: c.clientName,
                          })}
                          accessibilityState={{
                            busy: revoke.isPending && revoke.variables?.id === c.id,
                          }}
                          disabled={revoke.isPending}
                          hitSlop={8}
                          className="min-h-11 min-w-11 items-center justify-center"
                          onPress={() => disconnect(c.id, c.clientName)}
                        >
                          <Icon as={Trash2} size={20} color="danger" />
                        </Pressable>
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  ))}
                </ListGroup>
              )}
            </View>
            {data.allowed ? (
              <View className="gap-3">
                <Eyebrow className="px-1">{t("assistantConnect.howTitle")}</Eyebrow>
                <View className="gap-2 rounded-md bg-surface-secondary p-4">
                  {(["how1", "how2", "how3"] as const).map((k, i) => (
                    <Text key={k} className="font-body text-sm text-foreground">
                      {`${i + 1}. ${t(`assistantConnect.${k}`)}`}
                    </Text>
                  ))}
                  <Text
                    selectable
                    className="font-body text-sm text-muted"
                    style={{ writingDirection: "ltr" }}
                  >
                    {data.mcpUrl}
                  </Text>
                  <Button
                    size="sm"
                    variant="secondary"
                    accessibilityLabel={t("assistantConnect.share")}
                    onPress={() => void Share.share({ message: data.mcpUrl, url: data.mcpUrl })}
                  >
                    <Icon as={Share2} size={16} />
                    <Button.Label className="font-body-semibold">
                      {t("assistantConnect.share")}
                    </Button.Label>
                  </Button>
                </View>
              </View>
            ) : (
              <Text className="px-1 font-body text-sm text-muted">{t("assistantConnect.off")}</Text>
            )}
          </>
        )}
      </QueryState>
    </Screen>
  );
}
