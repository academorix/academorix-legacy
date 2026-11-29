import {
  useConnectorGrants,
  useOAuthGrants,
  useRevokeConnectorGrant,
  useRevokeOAuthGrant,
} from "@academorix/api/react";
import { isolate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button } from "heroui-native";
import { Plug } from "lucide-react-native";
import { Alert, RefreshControl, ScrollView, Text, View } from "react-native";

import { AiPoster } from "@/components/ai/ai-poster";
import { NeedsConnection } from "@/components/ai/read-failed";
import { toastFailure } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { errorKind } from "@/components/ui/error-kind";
import { Icon } from "@/components/ui/icon";
import { Rise } from "@/components/ui/rise";
import { QueryPending } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import { formatDate, relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { memberText } from "@/lib/member-text";
import { connectedApps, scopeLabelKey, type ConnectedApp } from "@/lib/oauth-connect";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";

/*
 * Connected apps (ACA-2726): every outside assistant the person allowed, in one list, newest
 * first, each with Revoke:
 *
 *   - apps connected with OAuth (`GET /identity/oauth/grants`, the person's own grants in each of
 *     their academies): the app, the address it returns to, the academy it acts in;
 *   - apps connected with a pasted code before OAuth (`GET /assistant/connectors/grants`), listed
 *     until their grant expires; the code is retired where the academy connects with OAuth.
 *
 * What it may do, when access ends and when it was last used come from the server. Revoke asks with
 * the native destructive confirm; the app stops working at once (an OAuth grant takes every token
 * with it). Where neither the older consent nor OAuth is on, the code list answers not_found and is
 * simply empty (with OAuth on it stays listed while a kept code can still work, so it can be revoked).
 */

const C = "mobile.ai.connectors";
const key = (k: string) => `${C}.${k}` as AcademorixMessageKey;
const day = (iso: string) =>
  formatDate(new Date(iso), { day: "numeric", month: "long", year: "numeric" });

export default function ConnectedAppsSheet() {
  const { t } = useI18n();
  const oauth = useOAuthGrants(true);
  const tokens = useConnectorGrants(true);
  const online = useIsOnline();
  // Neither the older consent nor OAuth on answers not_found: no pasted-code grants, nothing failed.
  const tokensOff = tokens.isError && errorKind(tokens.error, online) === "notFound";
  const tokensRead = tokens.data !== undefined || tokensOff;
  const apps = connectedApps(oauth.data?.grants ?? [], tokens.data?.grants ?? []);
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-6 px-5 pb-10 pt-8"
      refreshControl={
        <RefreshControl
          refreshing={oauth.isRefetching || tokens.isRefetching}
          onRefresh={() => {
            void oauth.refetch();
            void tokens.refetch();
          }}
        />
      }
    >
      <AiPoster
        index={0}
        testID="ai-apps-poster"
        eyebrow={t("mobile.ai.name")}
        title={t(key("appsTitle"))}
        body={t(key("appsIntro"))}
      />
      {!oauth.data ? (
        // Loading, offline or failed: the shared state names what did not load and offers Try again.
        <QueryPending query={oauth} rows={2} title={t("mobile.queryState.title.connectedApps")} />
      ) : !tokensRead ? (
        <QueryPending query={tokens} rows={2} title={t("mobile.queryState.title.connectedApps")} />
      ) : apps.length ? (
        <>
          <Eyebrow>{t(key("appsCount"), { count: apps.length })}</Eyebrow>
          {apps.map((app, i) => (
            <Rise key={`${app.kind}-${app.id}`} index={1 + i}>
              <AppCard app={app} />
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

function AppCard({ app }: { app: ConnectedApp }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const revokeOAuth = useRevokeOAuthGrant();
  const revokeToken = useRevokeConnectorGrant();
  const online = useIsOnline();
  const name = app.name ?? t("auth.oauth.thisApp");
  const pending = app.kind === "oauth" ? revokeOAuth.isPending : revokeToken.isPending;

  const done = {
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t(key("revoked")) });
    },
    onError: (e: unknown) => toastFailure(toast, t("mobile.ai.settings.saveFailed"), e),
  };

  const confirm = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t(key("revokeTitle"), { name }), t(key("revokeBody"), { name }), [
      { text: t(key("cancel")), style: "cancel" },
      {
        text: t(key("revoke")),
        style: "destructive",
        onPress: () =>
          app.kind === "oauth"
            ? revokeOAuth.mutate({ id: app.id }, done)
            : revokeToken.mutate(app.id, done),
      },
    ]);
  };

  return (
    <View
      testID={`ai-grant-${app.id}`}
      className="gap-2 rounded-2xl bg-surface px-4 py-4"
      accessibilityLabel={name}
    >
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-xl bg-surface-secondary">
          <Icon as={Plug} size={20} color="muted" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-heading-semibold text-base text-foreground">
            {memberText(name)}
          </Text>
          {app.domain ? (
            <Text className="font-body text-xs text-muted">{isolate(app.domain)}</Text>
          ) : null}
        </View>
      </View>
      {app.academy ? (
        <Text className="font-body text-sm text-foreground">
          {t(key("atAcademy"), { academy: memberText(app.academy) })}
        </Text>
      ) : null}
      {app.kind === "token" ? (
        <Text className="font-body text-xs text-muted" testID={`ai-grant-code-${app.id}`}>
          {t(key("viaCode"))}
        </Text>
      ) : null}
      {app.scopes.map((s) => {
        const k = scopeLabelKey(s);
        return (
          <Text key={s} className="font-body text-sm text-foreground">
            {`• ${k ? t(k) : s}`}
          </Text>
        );
      })}
      <Text className="font-body text-xs text-muted">
        {t(key("expires"), { date: day(app.expiresAt) })}
      </Text>
      <Text className="font-body text-xs text-muted">
        {app.lastUsedAt
          ? t(key("lastUsed"), { date: relativeFromNow(app.lastUsedAt) })
          : t(key("neverUsed"))}
      </Text>
      <Button
        variant="danger-soft"
        size="sm"
        className="mt-1 min-h-11 self-start"
        isDisabled={pending || !online}
        accessibilityLabel={t(key("revokeA11y"), { name })}
        testID={`ai-grant-revoke-${app.id}`}
        onPress={confirm}
      >
        {pending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t(key("revoke"))}</Button.Label>
      </Button>
      {!online ? <NeedsConnection testID={`ai-grant-offline-${app.id}`} /> : null}
    </View>
  );
}
