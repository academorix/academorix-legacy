import { stableErrorCode } from "@academorix/api";
import {
  useConnectorConsent,
  useCreateConnectorGrant,
  useOAuthConsent,
  useOAuthDecision,
} from "@academorix/api/react";
import type { AiConnectorScope } from "@academorix/domain";
import { isolate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { ArrowRight, Clock, ShieldCheck } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, Share, Text, View } from "react-native";

import { AiPoster } from "@/src/components/ai/ai-poster";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { toastFailure } from "@/src/components/commerce/feedback";
import { BusyButton } from "@/src/components/ui/busy-button";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { isConnectorTokenAlreadyShown } from "@/src/functions/connector-errors.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import {
  followableRedirect,
  keptScopes,
  oauthErrorView,
  requestQueryOf,
  scopeLabelKey,
  type OAuthSheetView,
} from "@/src/functions/oauth-connect.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSession } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

/*
 * Connect an outside assistant (a form sheet). Two ways in:
 *
 *   /ai/connect?request=<query>   the OAuth consent screen (ACA-2726; board AppConsent, ui.md
 *                                 "Connecting an outside app", phone sheet). An outside assistant
 *                                 (Claude, ChatGPT, Cursor, Codex) sent the person to
 *                                 `https://auth.<apex>/oauth/authorize?…`; the link opened the app
 *                                 (`+native-intent.tsx`). The server answers what to show for the
 *                                 request exactly as it came (`useOAuthConsent`): who asks and the
 *                                 address it returns to, the academy (the session's; switched with
 *                                 the app's academy switcher, never a request field), what it may
 *                                 do (each offered scope a switch, all on), what it can never do,
 *                                 how long, the account, then Cancel and Allow. Allow or Cancel
 *                                 (`useOAuthDecision`) answers where to send the person back; the
 *                                 sheet opens that address and closes. Nothing is granted until
 *                                 Allow is pressed; the assistant can never press it.
 *   /ai/connect?client=<id>       the older link (plan ai-full-scope §14). Where the academy
 *                                 connects with OAuth, the pasted token is retired: the sheet says
 *                                 to add Academorix in the assistant instead and mints nothing.
 *                                 Elsewhere (production until the switch-on) it is the consent
 *                                 that shows a connector token once, exactly as before.
 */

const C = "mobile.ai.connectors";
const key = (k: string) => `${C}.${k}` as AcademorixMessageKey;

export default function ConnectAssistantSheet() {
  const params = useLocalSearchParams<{ request?: string; client?: string; name?: string }>();
  if (typeof params.request === "string") return <OAuthConsentSheet raw={params.request} />;
  return (
    <TokenConsentSheet
      client={typeof params.client === "string" ? params.client : ""}
      name={typeof params.name === "string" ? params.name : undefined}
    />
  );
}

// --- the OAuth consent screen ---------------------------------------------------------------------

function OAuthConsentSheet({ raw }: { raw: string }) {
  const { t } = useI18n();
  const { me } = useSession();
  const { toast } = useToast();
  const online = useIsOnline();
  const [query] = useState(() => requestQueryOf(raw));
  const consent = useOAuthConsent(query);
  const decide = useOAuthDecision();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const data = consent.data ?? null;
  // The server's own redirect (an error for the app): followed at once, nothing to press.
  const serverRedirect = data?.outcome === "redirect" ? followableRedirect(data.redirectUrl) : null;
  useEffect(() => {
    if (!serverRedirect) return;
    void Linking.openURL(serverRedirect).finally(() => router.back());
  }, [serverRedirect]);

  const view: OAuthSheetView = !query
    ? "invalid"
    : leaving || serverRedirect
      ? "returning"
      : consent.isError
        ? oauthErrorView(stableErrorCode(consent.error))
        : data?.outcome === "closed"
          ? "closed"
          : data?.outcome === "consent"
            ? "consent"
            : "loading";

  const kept = useMemo(() => keptScopes(data?.scopes ?? [], off), [data, off]);
  const clientName = data?.client?.name ?? t("auth.oauth.thisApp");
  const academyName = data?.academy?.name ?? "";
  const manyAcademies = (me?.memberships.length ?? 0) > 1;
  const account = `${me?.user.firstName ?? ""} ${me?.user.lastName ?? ""}`.trim();

  const answer = (allow: boolean) => {
    if (!query) return;
    setFailed(null);
    if (allow && kept.length === 0) {
      setFailed(t("auth.oauth.chooseOne"));
      return;
    }
    decide.mutate(
      { query, allow, ...(allow ? { scopes: kept } : {}) },
      {
        onSuccess: ({ redirectUrl }) => {
          const to = followableRedirect(redirectUrl);
          if (!to) {
            setFailed(t("auth.oauth.error.failed"));
            return;
          }
          if (allow) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setLeaving(true);
          void Linking.openURL(to).finally(() => router.back());
        },
        onError: (e) => {
          const code = stableErrorCode(e);
          if (code === "identity_oauth_scope_missing") setFailed(t("auth.oauth.chooseOne"));
          else if (code === "identity_oauth_off")
            setFailed(t("auth.oauth.closed.switchOff", { academy: academyName }));
          else toastFailure(toast, t("auth.oauth.error.failed"), e);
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
        title={
          view === "consent" || view === "closed" || view === "returning"
            ? t("auth.oauth.title", { client: memberText(clientName) })
            : t(key("title"))
        }
        {...(view === "consent"
          ? {
              body: data?.client?.domain
                ? `${t("auth.oauth.backTo")} ${isolate(data.client.domain)}`
                : t("auth.oauth.backToDevice"),
            }
          : {})}
      />

      {view === "returning" ? (
        <View className="flex-row items-center gap-3" testID="ai-connect-returning">
          <ButtonSpinner />
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
            {t("auth.oauth.returning", { client: memberText(clientName) })}
          </Text>
        </View>
      ) : view === "invalid" || view === "region" ? (
        // A link the server refuses is never retried and never sent back to the app on its own.
        <Empty
          compact
          testID="ai-connect-invalid"
          title={t("auth.oauth.error.title")}
          description={
            view === "region" ? t("auth.oauth.error.region") : t("auth.oauth.error.invalid")
          }
          actionLabel={t("mobile.queryState.back")}
          actionTestID="ai-connect-invalid.back"
          onAction={() => router.back()}
        />
      ) : view === "closed" ? (
        <View className="gap-4">
          <Text className="font-body text-sm text-foreground" testID="ai-connect-closed">
            {data?.closedReason === "switch_off"
              ? t("auth.oauth.closed.switchOff", { academy: memberText(academyName) })
              : t("auth.oauth.closed.notOffered", { academy: memberText(academyName) })}
          </Text>
          <BusyButton
            busy={decide.isPending}
            variant="secondary"
            className="min-h-11"
            isDisabled={decide.isPending || !online}
            accessibilityLabel={t("auth.oauth.cancel")}
            testID="ai-connect-closed-cancel"
            onPress={() => answer(false)}
          >
            <Button.Label className="font-body-semibold">{t("auth.oauth.cancel")}</Button.Label>
          </BusyButton>
          {!online ? <NeedsConnection testID="ai-connect-closed-offline" /> : null}
        </View>
      ) : view === "consent" ? (
        <>
          {data?.client?.kind === "dynamic" ? (
            <Notice tone="warning" compact testID="ai-connect-unreviewed">
              {t("auth.oauth.unreviewed")}
            </Notice>
          ) : null}

          <Rise index={1} className="gap-2">
            <Eyebrow>{t("auth.oauth.whereTitle")}</Eyebrow>
            <View className="gap-3 rounded-2xl bg-surface px-4 py-3">
              <View className="gap-0.5">
                <Text className="font-body text-xs text-muted">{t("auth.oauth.academy")}</Text>
                <Text
                  className="font-body-semibold text-sm text-foreground"
                  testID="ai-connect-academy"
                >
                  {memberText(academyName)}
                </Text>
              </View>
              {manyAcademies ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-11 self-start"
                  isDisabled={decide.isPending}
                  accessibilityLabel={t("mobile.brand.switchAcademy")}
                  testID="ai-connect-switch-academy"
                  onPress={() => router.push("/switch-academy")}
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.brand.switchAcademy")}
                  </Button.Label>
                </Button>
              ) : null}
            </View>
          </Rise>

          <Rise index={2} className="gap-2">
            <Eyebrow>{t("auth.oauth.canTitle")}</Eyebrow>
            <View className="gap-3 rounded-2xl bg-surface px-4 py-3">
              {(data?.scopes ?? []).map((s) => {
                const k = scopeLabelKey(s);
                const label = k ? t(k) : s;
                return (
                  <SwitchRow
                    key={s}
                    variant="plain"
                    className="min-h-11"
                    titleClassName="font-body-medium text-sm text-foreground"
                    title={label}
                    selected={!off.has(s)}
                    disabled={decide.isPending}
                    accessibilityLabel={label}
                    switchTestID={`ai-connect-scope-${s}`}
                    onSelectedChange={(on) => {
                      void Haptics.selectionAsync();
                      setOff((prev) => {
                        const next = new Set(prev);
                        if (on) next.delete(s);
                        else next.add(s);
                        return next;
                      });
                    }}
                  />
                );
              })}
            </View>
            {kept.length === 0 ? (
              <Text accessibilityLiveRegion="polite" className="font-body text-xs text-danger">
                {t("auth.oauth.chooseOne")}
              </Text>
            ) : null}
            <Notice
              tone="info"
              icon={ShieldCheck}
              compact
              title={t("auth.oauth.never")}
              testID="ai-connect-never"
            >
              {t("auth.oauth.neverMore")}
            </Notice>
          </Rise>

          <Rise index={3} className="gap-2">
            <View className="flex-row items-start gap-2">
              <Icon as={Clock} size={16} color="muted" />
              <View className="flex-1 gap-1">
                <Text className="font-body text-sm text-muted">
                  {t("auth.oauth.howLongValue", { days: data?.expiresInDays ?? 90 })}
                </Text>
                {data?.replaces ? (
                  <Text className="font-body text-sm text-muted">
                    {t("auth.oauth.replaces", { client: memberText(clientName) })}
                  </Text>
                ) : null}
              </View>
            </View>
            {account ? (
              <View className="gap-0.5">
                <Text className="font-body text-xs text-muted">{t("auth.oauth.account")}</Text>
                <Text className="font-body-semibold text-sm text-foreground">
                  {memberText(account)}
                </Text>
              </View>
            ) : null}
          </Rise>

          {failed ? (
            <Text accessibilityRole="alert" className="font-body text-sm text-danger">
              {failed}
            </Text>
          ) : null}

          <View className="gap-3">
            <BusyButton
              busy={decide.isPending}
              className="min-h-11"
              isDisabled={kept.length === 0 || decide.isPending || !online}
              accessibilityLabel={t("auth.oauth.allow")}
              testID="ai-connect-allow"
              onPress={() => answer(true)}
            >
              <Button.Label className="font-body-semibold">{t("auth.oauth.allow")}</Button.Label>
              <Icon as={ArrowRight} size={16} color="accent-foreground" mirror />
            </BusyButton>
            {!online ? <NeedsConnection testID="ai-connect-offline" /> : null}
            <Button
              variant="secondary"
              className="min-h-11"
              isDisabled={decide.isPending || !online}
              accessibilityLabel={t("auth.oauth.cancel")}
              testID="ai-connect-cancel"
              onPress={() => answer(false)}
            >
              <Button.Label className="font-body-semibold">{t("auth.oauth.cancel")}</Button.Label>
            </Button>
          </View>
        </>
      ) : view === "unreachable" || view === "failed" || view === "loading" ? (
        // Loading, offline or failed: the shared state names what did not load and offers Try again.
        <QueryPending query={consent} rows={3} title={t("mobile.queryState.title.connector")} />
      ) : null}
    </ScrollView>
  );
}

// --- the older link: a pasted connector token, retired where OAuth is on -------------------------

function TokenConsentSheet({ client, name: asked }: { client: string; name: string | undefined }) {
  const { t } = useI18n();
  const consent = useConnectorConsent(client, asked, !!client);
  const create = useCreateConnectorGrant();
  const { toast } = useToast();
  const online = useIsOnline();
  const [picked, setPicked] = useState<ReadonlySet<AiConnectorScope>>(new Set(["billing.read"]));
  const [token, setToken] = useState<string | null>(null);
  /** The same Allow was sent again: the grant exists and its token is shown only once (AI-D17). */
  const [alreadyShown, setAlreadyShown] = useState(false);
  const c = consent.data;
  const name = c?.clientName ?? client;
  const retired = c?.pastedTokenRetired === true;

  const allow = () => {
    if (!c || !picked.size || retired) return;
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
        titleKey={c ? key("consentTitle") : key("title")}
        {...(c && !token && !retired
          ? { body: t(key("consentIntro"), { name }), bodyKey: key("consentIntro") }
          : {})}
      />

      {retired ? (
        // ACA-2726: no pasted token any more; the assistant connects with OAuth and asks here.
        <View className="gap-4" testID="ai-connect-retired">
          <Eyebrow>{t(key("retiredTitle"))}</Eyebrow>
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
            {t(key("retiredBody"), { name: memberText(name) })}
          </Text>
          <Button
            variant="secondary"
            className="min-h-11"
            accessibilityLabel={t(key("openApps"))}
            testID="ai-connect-retired-apps"
            onPress={() => router.replace("/ai/connected-apps")}
          >
            <Button.Label className="font-body-semibold">{t(key("openApps"))}</Button.Label>
          </Button>
          <Button
            className="min-h-11"
            accessibilityLabel={t(key("done"))}
            testID="ai-connect-retired-done"
            onPress={() => router.back()}
          >
            <Button.Label className="font-body-semibold">{t(key("done"))}</Button.Label>
          </Button>
        </View>
      ) : alreadyShown ? (
        <View className="gap-4">
          <Eyebrow>{t(key("alreadyShownTitle"))}</Eyebrow>
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
            {t(key("alreadyShownBody"), { name: memberText(name) })}
          </Text>
          <Button
            className="min-h-11"
            accessibilityLabel={t(key("openApps"))}
            onPress={() => router.replace("/ai/connected-apps")}
          >
            <Button.Label className="font-body-semibold">{t(key("openApps"))}</Button.Label>
          </Button>
          <Button
            variant="secondary"
            className="min-h-11"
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
            className="min-h-11"
            accessibilityLabel={t(key("copy"))}
            testID="ai-connect-copy"
            onPress={() => void Share.share({ message: token })}
          >
            <Button.Label className="font-body-semibold">{t(key("copy"))}</Button.Label>
          </Button>
          <Button
            className="min-h-11"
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
            <BusyButton
              busy={create.isPending}
              className="min-h-11"
              isDisabled={!picked.size || create.isPending || !online}
              accessibilityLabel={t(key("allow"))}
              testID="ai-connect-allow"
              onPress={allow}
            >
              <Button.Label className="font-body-semibold">{t(key("allow"))}</Button.Label>
            </BusyButton>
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
        // No assistant to connect (a link without `client` or a request): nothing to retry, a way back.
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
