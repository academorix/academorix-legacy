import { useConnectorConsent, useCreateConnectorGrant } from "@academorix/api/react";
import type { AiConnectorScope } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { ScrollView, Share, Text, View } from "react-native";

import { AiPoster } from "@/src/components/ai/ai-poster";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY } from "@/src/components/ui/error-kind";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { Eyebrow } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { isConnectorTokenAlreadyShown } from "@/src/functions/connector-errors.function";
import { memberText } from "@/src/functions/member-text.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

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
  const online = useIsOnline();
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
          toastFailure(toast, t("mobile.ai.settings.saveFailed"), e);
        },
      },
    );
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <AiPoster
        index={0}
        testID="ai-connect-poster"
        eyebrow={t("mobile.ai.name")}
        title={c ? t(key("consentTitle"), { name }) : t(key("title"))}
        {...(c && !token ? { body: t(key("consentIntro"), { name }) } : {})}
      />

      {alreadyShown ? (
        <View className="gap-4">
          <Eyebrow>{t(key("alreadyShownTitle"))}</Eyebrow>
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
            {t(key("alreadyShownBody"), { name: memberText(name) })}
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
          <View className="flex-row items-center gap-3">
            <SuccessTick size={48} label={t(key("tokenTitle"))} testID="ai-connect-tick" />
            <Eyebrow>{t(key("tokenTitle"))}</Eyebrow>
          </View>
          <Text className="font-body text-sm text-foreground">
            {t(key("tokenBody"), { name: memberText(name) })}
          </Text>
          {/* Shown once and never in a test id or a log; settled at once (a long token). */}
          <CodeDisplay code={token} label={t(key("tokenTitle"))} calm />
          <Button
            variant="secondary"
            accessibilityLabel={t(key("copy"))}
            testID="ai-connect-copy"
            onPress={() => void Share.share({ message: token })}
          >
            <Button.Label className="font-body-semibold">{t(key("copy"))}</Button.Label>
          </Button>
          <Button
            accessibilityLabel={t(key("done"))}
            testID="ai-connect-done"
            onPress={() => router.back()}
          >
            <Button.Label className="font-body-semibold">{t(key("done"))}</Button.Label>
          </Button>
        </View>
      ) : c ? (
        <>
          <Rise index={1} className="gap-2">
            <Eyebrow>{t(key("scopesLabel"))}</Eyebrow>
            <View className="gap-3 rounded-2xl bg-surface px-4 py-3">
              {c.scopes.map((s) => {
                const label = t(key(`scope.${s}`));
                return (
                  <SwitchRow
                    key={s}
                    variant="plain"
                    className="min-h-11"
                    titleClassName="font-body-medium text-sm text-foreground"
                    title={label}
                    selected={picked.has(s)}
                    accessibilityLabel={label}
                    switchTestID={`ai-connect-scope-${s}`}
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
                );
              })}
            </View>
            {!picked.size ? (
              <Text accessibilityLiveRegion="polite" className="font-body text-xs text-danger">
                {t(key("chooseOne"))}
              </Text>
            ) : null}
          </Rise>
          <Rise index={2} className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">{t(key("neverPay"))}</Text>
            <Text className="font-body text-sm text-muted">
              {t(key("expiry"), { days: c.expiresInDays })}
            </Text>
            {c.connected ? (
              <Text className="font-body text-sm text-muted">
                {t(key("replaces"), { name: memberText(name) })}
              </Text>
            ) : null}
          </Rise>
          <View className="gap-3">
            <Button
              className="min-h-11"
              isDisabled={!picked.size || create.isPending || !online}
              accessibilityLabel={t(key("allow"))}
              testID="ai-connect-allow"
              onPress={allow}
            >
              {create.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">{t(key("allow"))}</Button.Label>
            </Button>
            {!online ? <NeedsConnection testID="ai-connect-offline" /> : null}
            <Button
              variant="secondary"
              className="min-h-11"
              accessibilityLabel={t(key("cancel"))}
              testID="ai-connect-cancel"
              onPress={() => router.back()}
            >
              <Button.Label className="font-body-semibold">{t(key("cancel"))}</Button.Label>
            </Button>
          </View>
        </>
      ) : !client ? (
        // No assistant to connect (a link without `client`): nothing to retry, a way back.
        <Empty
          compact
          testID="ai-connect-missing"
          title={t("mobile.queryState.title.connector")}
          description={t(ERROR_COPY.notFound.descriptionKey)}
          actionLabel={t("mobile.queryState.back")}
          actionTestID="ai-connect-missing.back"
          onAction={() => router.back()}
        />
      ) : (
        // Loading, offline or failed: the shared state names what did not load and offers Try again.
        <QueryPending query={consent} rows={2} title={t("mobile.queryState.title.connector")} />
      )}
    </ScrollView>
  );
}
