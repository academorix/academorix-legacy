import { useConnectorConsent, useCreateConnectorGrant } from "@academorix/api/react";
import type { AiConnectorScope } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Switch } from "heroui-native";
import { useState } from "react";
import { ScrollView, Share, Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { Eyebrow, Title } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { isConnectorTokenAlreadyShown } from "@/lib/connector-errors";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";

/*
 * Connect an outside assistant (plan ai-full-scope §14; `ai.connectors.consent`): the consent a
 * guardian gives before their own AI assistant may use the family's billing through the billing
 * MCP server. Opened as `/ai/connect?client=<id>&name=<name>` (a form sheet). The scopes, the
 * 90-day expiry and whether a grant already exists are the server's answer
 * (`GET /assistant/connectors/consent`); paying is never offered. Allow creates the grant and shows
 * its connector token once (Share, so the person can paste it into the assistant); Cancel closes.
 * Least access first: only "Read balances and invoices" starts switched on.
 */

const C = "mobile.ai.connectors";
const key = (k: string) => `${C}.${k}` as AcademorixMessageKey;

export default function ConnectAssistantSheet() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ client?: string; name?: string }>();
  const client = typeof params.client === "string" ? params.client : "";
  const consent = useConnectorConsent(client, params.name, !!client);
  const create = useCreateConnectorGrant();
  const { toast } = useToast();
  const [picked, setPicked] = useState<ReadonlySet<AiConnectorScope>>(new Set(["billing.read"]));
  const [token, setToken] = useState<string | null>(null);
  /** The same Allow was sent again: the grant exists and its token is shown only once (AI-D17). */
  const [alreadyShown, setAlreadyShown] = useState(false);
  const c = consent.data;
  const name = c?.clientName ?? client;

  const allow = () => {
    if (!c || !picked.size) return;
    create.mutate(
      { clientId: c.clientId, clientName: c.clientName, scopes: [...picked] },
      {
        onSuccess: (r) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setToken(r.token);
        },
        onError: (e) => {
          if (isConnectorTokenAlreadyShown(e)) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            setAlreadyShown(true);
            return;
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.ai.settings.saveFailed"),
            ...(e instanceof Error ? { description: e.message } : {}),
          });
        },
      },
    );
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="flex-row items-center gap-2">
        <AiMark size={22} />
        <Title>{c ? t(key("consentTitle"), { name }) : t(key("title"))}</Title>
      </View>

      {alreadyShown ? (
        <View className="gap-4">
          <Eyebrow>{t(key("alreadyShownTitle"))}</Eyebrow>
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
            {t(key("alreadyShownBody"), { name })}
          </Text>
          <Button
            accessibilityLabel={t(key("openApps"))}
            onPress={() => router.replace("/ai/connected-apps")}
          >
            <Button.Label className="font-body-semibold">{t(key("openApps"))}</Button.Label>
          </Button>
          <Button
            variant="secondary"
            accessibilityLabel={t(key("done"))}
            onPress={() => router.back()}
          >
            <Button.Label className="font-body-semibold">{t(key("done"))}</Button.Label>
          </Button>
        </View>
      ) : token ? (
        <View className="gap-4">
          <Eyebrow>{t(key("tokenTitle"))}</Eyebrow>
          <Text className="font-body text-sm text-foreground">{t(key("tokenBody"), { name })}</Text>
          <Text
            selectable
            className="rounded-xl bg-surface px-4 py-3 font-mono text-sm text-foreground"
            accessibilityLabel={t(key("tokenTitle"))}
          >
            {token}
          </Text>
          <Button
            variant="secondary"
            accessibilityLabel={t(key("copy"))}
            onPress={() => void Share.share({ message: token })}
          >
            <Button.Label className="font-body-semibold">{t(key("copy"))}</Button.Label>
          </Button>
          <Button accessibilityLabel={t(key("done"))} onPress={() => router.back()}>
            <Button.Label className="font-body-semibold">{t(key("done"))}</Button.Label>
          </Button>
        </View>
      ) : c ? (
        <>
          <Text className="font-body text-sm text-foreground">
            {t(key("consentIntro"), { name })}
          </Text>
          <View className="gap-2">
            <Eyebrow>{t(key("scopesLabel"))}</Eyebrow>
            <View className="gap-3 rounded-2xl bg-surface px-4 py-3">
              {c.scopes.map((s) => {
                const label = t(key(`scope.${s}`));
                return (
                  <View key={s} className="min-h-11 flex-row items-center justify-between gap-3">
                    <Text className="flex-1 font-body-medium text-sm text-foreground">{label}</Text>
                    <Switch
                      isSelected={picked.has(s)}
                      accessibilityLabel={label}
                      onSelectedChange={(on) => {
                        void Haptics.selectionAsync();
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (on) next.add(s);
                          else next.delete(s);
                          return next;
                        });
                      }}
                    />
                  </View>
                );
              })}
            </View>
            {!picked.size ? (
              <Text accessibilityLiveRegion="polite" className="font-body text-xs text-danger">
                {t(key("chooseOne"))}
              </Text>
            ) : null}
          </View>
          <Text className="font-body-semibold text-sm text-foreground">{t(key("neverPay"))}</Text>
          <Text className="font-body text-sm text-muted">
            {t(key("expiry"), { days: c.expiresInDays })}
          </Text>
          {c.connected ? (
            <Text className="font-body text-sm text-muted">{t(key("replaces"), { name })}</Text>
          ) : null}
          <View className="gap-3">
            <Button
              isDisabled={!picked.size || create.isPending}
              accessibilityLabel={t(key("allow"))}
              onPress={allow}
            >
              <Button.Label className="font-body-semibold">{t(key("allow"))}</Button.Label>
            </Button>
            <Button
              variant="secondary"
              accessibilityLabel={t(key("cancel"))}
              onPress={() => router.back()}
            >
              <Button.Label className="font-body-semibold">{t(key("cancel"))}</Button.Label>
            </Button>
          </View>
        </>
      ) : (
        <Text
          accessibilityLiveRegion="polite"
          className={`font-body text-sm ${consent.isError ? "text-danger" : "text-muted"}`}
        >
          {consent.isError || !client ? t(key("loadError")) : t("mobile.ai.settings.loading")}
        </Text>
      )}
    </ScrollView>
  );
}
