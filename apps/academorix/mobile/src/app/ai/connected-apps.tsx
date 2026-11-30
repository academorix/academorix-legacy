import type { ConnectorGrant } from "@academorix/api";
import { useConnectorGrants, useRevokeConnectorGrant } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button } from "heroui-native";
import { Plug } from "lucide-react-native";
import { Alert, RefreshControl, ScrollView, Text, View } from "react-native";

import { AiPoster } from "@/src/components/ai/ai-poster";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatDate, relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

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
      <AiPoster
        index={0}
        testID="ai-apps-poster"
        eyebrow={t("mobile.ai.name")}
        title={t(key("appsTitle"))}
        body={t(key("appsIntro"))}
      />
      {!q.data ? (
        // Loading, offline or failed: the shared state names what did not load and offers Try again.
        <QueryPending query={q} rows={2} title={t("mobile.queryState.title.connectedApps")} />
      ) : grants.length ? (
        <>
          <Eyebrow>{t(key("appsCount"), { count: grants.length })}</Eyebrow>
          {grants.map((g, i) => (
            <Rise key={g.id} index={1 + i}>
              <GrantCard grant={g} />
            </Rise>
          ))}
        </>
      ) : (
        <Empty
          compact
          icon={Plug}
          testID="ai-apps-empty"
          title={t(key("appsEmpty"))}
          description={t("mobile.ai.state.connectedAppsEmptyBody")}
        />
      )}
    </ScrollView>
  );
}

function GrantCard({ grant }: { grant: ConnectorGrant }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const revoke = useRevokeConnectorGrant();
  const online = useIsOnline();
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
            onError: (e) => toastFailure(toast, t("mobile.ai.settings.saveFailed"), e),
          }),
      },
    ]);
  };

  return (
    <View testID={`ai-grant-${grant.id}`} className="gap-2 rounded-2xl bg-surface px-4 py-4">
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-xl bg-surface-secondary">
          <Icon as={Plug} size={20} color="muted" />
        </View>
        <Text className="flex-1 font-heading-semibold text-base text-foreground">
          {memberText(name)}
        </Text>
      </View>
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
        variant="danger-soft"
        size="sm"
        className="mt-1 min-h-11 self-start"
        isDisabled={revoke.isPending || !online}
        accessibilityLabel={t(key("revokeA11y"), { name })}
        testID={`ai-grant-revoke-${grant.id}`}
        onPress={confirm}
      >
        {revoke.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t(key("revoke"))}</Button.Label>
      </Button>
      {!online ? <NeedsConnection testID={`ai-grant-offline-${grant.id}`} /> : null}
    </View>
  );
}
