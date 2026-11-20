import type { ConnectorGrant } from "@academorix/api";
import { useConnectorGrants, useRevokeConnectorGrant } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button } from "heroui-native";
import { Alert, RefreshControl, ScrollView, Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { Title } from "@/components/ui/typography";
import { formatDate, relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";

/*
 * Connected apps (plan ai-full-scope §14; `ai.connectors.consent`): the outside assistants a
 * guardian allowed to use their family's billing, from the server (`GET /assistant/connectors/
 * grants`, live grants only): the app's name, what it may do, when access ends and when it was
 * last used. Revoke asks with the native destructive confirm, then the app stops working at once.
 */

const C = "mobile.ai.connectors";
const key = (k: string) => `${C}.${k}` as AcademorixMessageKey;
const day = (iso: string) =>
  formatDate(new Date(iso), { day: "numeric", month: "long", year: "numeric" });

export default function ConnectedAppsSheet() {
  const { t } = useI18n();
  const q = useConnectorGrants(true);
  const grants = q.data?.grants ?? [];
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-6 px-5 pb-10 pt-8"
      refreshControl={
        <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
      }
    >
      <View className="flex-row items-center gap-2">
        <AiMark size={22} />
        <Title>{t(key("appsTitle"))}</Title>
      </View>
      <Text className="font-body text-sm text-muted">{t(key("appsIntro"))}</Text>
      {q.isError ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
          {t(key("loadError"))}
        </Text>
      ) : !q.data ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {t("mobile.ai.settings.loading")}
        </Text>
      ) : grants.length ? (
        grants.map((g) => <GrantCard key={g.id} grant={g} />)
      ) : (
        <Text className="font-body text-sm text-muted">{t(key("appsEmpty"))}</Text>
      )}
    </ScrollView>
  );
}

function GrantCard({ grant }: { grant: ConnectorGrant }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const revoke = useRevokeConnectorGrant();
  const name = grant.clientName;

  const confirm = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t(key("revokeTitle"), { name }), t(key("revokeBody"), { name }), [
      { text: t(key("cancel")), style: "cancel" },
      {
        text: t(key("revoke")),
        style: "destructive",
        onPress: () =>
          revoke.mutate(grant.id, {
            onSuccess: () => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              toast.show({ variant: "success", label: t(key("revoked")) });
            },
            onError: (e) => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
              toast.show({
                variant: "danger",
                label: t("mobile.ai.settings.saveFailed"),
                ...(e instanceof Error ? { description: e.message } : {}),
              });
            },
          }),
      },
    ]);
  };

  return (
    <View className="gap-2 rounded-2xl bg-surface px-4 py-4">
      <Text className="font-heading-semibold text-base text-foreground">{name}</Text>
      {grant.scopes.map((s) => (
        <Text key={s} className="font-body text-sm text-foreground">
          {`• ${t(key(`scope.${s}`))}`}
        </Text>
      ))}
      <Text className="font-body text-xs text-muted">
        {t(key("expires"), { date: day(grant.expiresAt) })}
      </Text>
      <Text className="font-body text-xs text-muted">
        {grant.lastUsedAt
          ? t(key("lastUsed"), { date: relativeFromNow(grant.lastUsedAt) })
          : t(key("neverUsed"))}
      </Text>
      <Button
        variant="danger"
        size="sm"
        className="mt-1 self-start"
        isDisabled={revoke.isPending}
        accessibilityLabel={t(key("revokeA11y"), { name })}
        onPress={confirm}
      >
        <Button.Label className="font-body-semibold">{t(key("revoke"))}</Button.Label>
      </Button>
    </View>
  );
}
