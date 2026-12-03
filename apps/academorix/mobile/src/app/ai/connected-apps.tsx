import type { AiAssistantChannel, ChannelLink } from "@academorix/api";
import {
  useAiChannelConsents,
  useChannelLinks,
  useConnectorGrants,
  useOAuthGrants,
  useRevokeChannelLink,
  useRevokeConnectorGrant,
  useRevokeOAuthGrant,
  useUnlinkAiChannel,
} from "@academorix/api/react";
import { isolate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button } from "heroui-native";
import { Mail, MessageCircle, MessagesSquare, Plug } from "lucide-react-native";
import { Alert, RefreshControl, ScrollView, Text, View } from "react-native";

import { AiPoster } from "@/src/components/ai/ai-poster";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { toastFailure } from "@/src/components/commerce/feedback";
import { BusyButton } from "@/src/components/ui/busy-button";
import { Empty } from "@/src/components/ui/empty";
import { errorKind } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatDate, relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import {
  channelLabelKey,
  connectedApps,
  scopeLabelKey,
  type ConnectedApp,
  type ConnectedChannel,
} from "@/src/functions/oauth-connect.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * Connected apps (ACA-2726): every outside assistant the person allowed and every chat channel the
 * Assistant answers them on, in one list, each with its way to end it:
 *
 *   - chats linked to the Academorix Assistant here (ACA-2718, `GET /assistant/channel-links`, live
 *     links only), first: the channel and the chat's last four characters (never the number), when
 *     the link ends and when it was last used, and Remove (the chat gets the sign-in reply again).
 *     Linking itself happens in the chat and on the sign-in page;
 *   - apps connected with OAuth (`GET /identity/oauth/grants`, the person's own grants in each of
 *     their academies): the app, the address it returns to, the academy it acts in;
 *   - apps connected with a pasted code before OAuth (`GET /assistant/connectors/grants`), listed
 *     until their grant expires; the code is retired where the academy connects with OAuth;
 *   - chat channels linked in this academy (`GET /assistant/ai/channel-consents`, ACA-2755):
 *     WhatsApp, Telegram, email, Apple Messages, with the link's hint (•••4567, never the number)
 *     and whether the person's own switch is on. Unlink revokes every link of that channel and
 *     withdraws its yes (`useUnlinkAiChannel`, never refused by a flag or a role).
 *
 * The apps come newest first, then the channels in the server's order (a link has no date on the
 * wire). What an app may do, when access ends and when it was last used come from the server.
 * Revoke, Remove and Unlink ask with the native destructive confirm; the app or channel stops at
 * once (an OAuth grant takes every token with it). Where neither the older consent nor OAuth is on,
 * the code list answers not_found and is simply empty (with OAuth on it stays listed while a kept
 * code can still work, so it can be revoked); a channel list that answers not_found is empty the
 * same way.
 */

const CHANNEL_KEY: Readonly<
  Record<AiAssistantChannel, `mobile.ai.chatLinks.channel.${AiAssistantChannel}`>
> = {
  whatsapp: "mobile.ai.chatLinks.channel.whatsapp",
  telegram: "mobile.ai.chatLinks.channel.telegram",
  email: "mobile.ai.chatLinks.channel.email",
  apple: "mobile.ai.chatLinks.channel.apple",
};

const C = "mobile.ai.connectors";
const key = (k: string) => `${C}.${k}` as AcademorixMessageKey;
const day = (iso: string) =>
  formatDate(new Date(iso), { day: "numeric", month: "long", year: "numeric" });

export default function ConnectedAppsSheet() {
  const { t } = useI18n();
  const oauth = useOAuthGrants(true);
  const tokens = useConnectorGrants(true);
  const channels = useAiChannelConsents(true);
  const chats = useChannelLinks(true);
  const chatLinks = chats.data?.links ?? [];
  const online = useIsOnline();
  // Neither the older consent nor OAuth on answers not_found: no pasted-code grants, nothing failed.
  const tokensOff = tokens.isError && errorKind(tokens.error, online) === "notFound";
  const tokensRead = tokens.data !== undefined || tokensOff;
  const channelsOff = channels.isError && errorKind(channels.error, online) === "notFound";
  const channelsRead = channels.data !== undefined || channelsOff;
  const items = connectedApps(
    oauth.data?.grants ?? [],
    tokens.data?.grants ?? [],
    channels.data?.channels ?? [],
  );
  const apps = items.filter((r): r is ConnectedApp => r.kind !== "channel");
  const links = items.filter((r): r is ConnectedChannel => r.kind === "channel");
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-6 px-5 pb-10 pt-8"
      refreshControl={
        <RefreshControl
          refreshing={
            oauth.isRefetching || tokens.isRefetching || channels.isRefetching || chats.isRefetching
          }
          onRefresh={() => {
            void oauth.refetch();
            void tokens.refetch();
            void channels.refetch();
            void chats.refetch();
          }}
        />
      }
    >
      <AiPoster
        index={0}
        testID="ai-apps-poster"
        eyebrow={t("mobile.ai.name")}
        title={t(key("appsTitle"))}
        body={t(key("appsIntroAll"))}
      />
      {chatLinks.length ? (
        <>
          <Eyebrow>{t("mobile.ai.chatLinks.count", { count: chatLinks.length })}</Eyebrow>
          {chatLinks.map((l, i) => (
            <Rise key={l.id} index={1 + i}>
              <ChatLinkCard link={l} />
            </Rise>
          ))}
        </>
      ) : null}
      {!oauth.data ? (
        // Loading, offline or failed: the shared state names what did not load and offers Try again.
        <QueryPending query={oauth} rows={2} title={t("mobile.queryState.title.connectedApps")} />
      ) : !tokensRead ? (
        <QueryPending query={tokens} rows={2} title={t("mobile.queryState.title.connectedApps")} />
      ) : !channelsRead ? (
        <QueryPending
          query={channels}
          rows={1}
          title={t("mobile.queryState.title.connectedApps")}
        />
      ) : items.length ? (
        <>
          {apps.length ? <Eyebrow>{t(key("appsCount"), { count: apps.length })}</Eyebrow> : null}
          {apps.map((app, i) => (
            <Rise key={`${app.kind}-${app.id}`} index={1 + chatLinks.length + i}>
              <AppCard app={app} />
            </Rise>
          ))}
          {links.length ? <Eyebrow>{t(key("channelsTitle"))}</Eyebrow> : null}
          {links.map((link, i) => (
            <Rise key={`channel-${link.channel}`} index={1 + chatLinks.length + apps.length + i}>
              <ChannelCard link={link} />
            </Rise>
          ))}
        </>
      ) : chatLinks.length ? null : (
        <Empty
          compact
          icon={Plug}
          testID="ai-apps-empty"
          title={t(key("appsEmpty"))}
          description={t("mobile.ai.state.connectedAppsEmptyBody")}
        />
      )}
      {/* Board AssistantPhoneStates (ACA-3880): the audit line under the list. */}
      <Text testID="ai-apps-recorded" className="font-body text-xs text-muted">
        {t("mobile.ai.connectors.recorded")}
      </Text>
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
      <BusyButton
        busy={pending}
        variant="danger-soft"
        size="sm"
        className="mt-1 min-h-11 self-start"
        isDisabled={pending || !online}
        accessibilityLabel={t(key("revokeA11y"), { name })}
        testID={`ai-grant-revoke-${app.id}`}
        onPress={confirm}
      >
        <Button.Label className="font-body-semibold">{t(key("revoke"))}</Button.Label>
      </BusyButton>
      {!online ? <NeedsConnection testID={`ai-grant-offline-${app.id}`} /> : null}
    </View>
  );
}

/** A linked chat channel: its name, the link's hint, the person's switch and Unlink (ACA-2755). */
function ChannelCard({ link }: { link: ConnectedChannel }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const unlink = useUnlinkAiChannel();
  const online = useIsOnline();
  const name = t(channelLabelKey(link.channel));

  const confirm = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t(key("unlinkTitle"), { channel: name }), t(key("unlinkBody"), { channel: name }), [
      { text: t(key("cancel")), style: "cancel" },
      {
        text: t(key("unlink")),
        style: "destructive",
        onPress: () =>
          unlink.mutate(link.channel, {
            onSuccess: () => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              toast.show({ variant: "success", label: t(key("unlinked"), { channel: name }) });
            },
            onError: (e: unknown) => toastFailure(toast, t("mobile.ai.settings.saveFailed"), e),
          }),
      },
    ]);
  };

  return (
    <View
      testID={`ai-channel-${link.channel}`}
      className="gap-2 rounded-2xl bg-surface px-4 py-4"
      accessibilityLabel={name}
    >
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-xl bg-surface-secondary">
          <Icon as={link.channel === "email" ? Mail : MessageCircle} size={20} color="muted" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-heading-semibold text-base text-foreground">{name}</Text>
          {link.hint ? (
            <Text
              className="font-body text-xs text-muted"
              testID={`ai-channel-hint-${link.channel}`}
            >
              {t(key("channelLinked"), { hint: isolate(link.hint) })}
            </Text>
          ) : null}
        </View>
      </View>
      <Text
        className="font-body text-sm text-foreground"
        testID={`ai-channel-state-${link.channel}`}
      >
        {t(key(link.on ? "channelOn" : "channelOff"))}
      </Text>
      <BusyButton
        busy={unlink.isPending}
        variant="danger-soft"
        size="sm"
        className="mt-1 min-h-11 self-start"
        isDisabled={unlink.isPending || !online}
        accessibilityLabel={t(key("unlinkA11y"), { channel: name })}
        testID={`ai-channel-unlink-${link.channel}`}
        onPress={confirm}
      >
        <Button.Label className="font-body-semibold">{t(key("unlink"))}</Button.Label>
      </BusyButton>
      {!online ? <NeedsConnection testID={`ai-channel-offline-${link.channel}`} /> : null}
    </View>
  );
}

function ChatLinkCard({ link }: { link: ChannelLink }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const revoke = useRevokeChannelLink();
  const online = useIsOnline();
  const channel = t(CHANNEL_KEY[link.channel]);

  const confirm = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      t("mobile.ai.chatLinks.removeTitle", { channel }),
      t("mobile.ai.chatLinks.removeBody", { hint: link.hint }),
      [
        { text: t(key("cancel")), style: "cancel" },
        {
          text: t("mobile.ai.chatLinks.remove"),
          style: "destructive",
          onPress: () =>
            revoke.mutate(link.id, {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({
                  variant: "success",
                  label: t("mobile.ai.chatLinks.removed", { channel }),
                });
              },
              onError: (e) => toastFailure(toast, t("mobile.ai.settings.saveFailed"), e),
            }),
        },
      ],
    );
  };

  return (
    <View testID={`ai-chat-${link.id}`} className="gap-2 rounded-2xl bg-surface px-4 py-4">
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-xl bg-surface-secondary">
          <Icon as={MessagesSquare} size={20} color="muted" />
        </View>
        <Text className="flex-1 font-heading-semibold text-base text-foreground">
          {`${channel} ${link.hint}`}
        </Text>
      </View>
      <Text className="font-body text-xs text-muted">
        {t(key("expires"), { date: day(link.expiresAt) })}
      </Text>
      <Text className="font-body text-xs text-muted">
        {link.lastUsedAt
          ? t(key("lastUsed"), { date: relativeFromNow(link.lastUsedAt) })
          : t(key("neverUsed"))}
      </Text>
      <BusyButton
        busy={revoke.isPending}
        variant="danger-soft"
        size="sm"
        className="mt-1 min-h-11 self-start"
        isDisabled={revoke.isPending || !online}
        accessibilityLabel={t("mobile.ai.chatLinks.removeA11y", { channel, hint: link.hint })}
        testID={`ai-chat-remove-${link.id}`}
        onPress={confirm}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.ai.chatLinks.remove")}
        </Button.Label>
      </BusyButton>
      {!online ? <NeedsConnection testID={`ai-chat-offline-${link.id}`} /> : null}
    </View>
  );
}
