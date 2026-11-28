import { isApiError, stableErrorCode } from "@academorix/api";
import {
  useConfirmFootbarConnect,
  useConnectFootbar,
  useFootbarStatus,
} from "@academorix/api/react";
import { FOOTBAR_CONSENT_TEXT_VERSION, type Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button, ListGroup } from "heroui-native";
import { Activity, Clock, ShieldCheck, Star, Trash2, Watch } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View, type ViewProps } from "react-native";
import type { LucideIcon } from "lucide-react-native";

import { useToast } from "@/lib/toast";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { QueryPending, usePullRefresh } from "@/components/ui/screen";
import { Eyebrow, Title } from "@/components/ui/typography";
import { SwitchRow } from "@/components/ui/switch-row";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { FormError } from "@/components/ui/form-field";

/** Where our server's Footbar callback sends the browser back to (the app scheme in every build). */
const returnUrl = () => Linking.createURL("integrations/footbar/connected");

/**
 * Consent step before connecting Footbar: what is shared with the academy, a consent switch
 * that must be on, then "Continue to Footbar". In sandbox (fixtures) the connection is
 * confirmed directly; otherwise the Footbar sign-in opens in an auth session and the state it
 * returns is confirmed. A native formSheet route.
 */
export default function FootbarConnectSheet() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const status = useFootbarStatus(athleteId);
  const connect = useConnectFootbar();
  const confirm = useConfirmFootbarConnect();
  const { toast } = useToast();
  const online = useIsOnline();
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = usePullRefresh(() => status.refetch());

  if (!status.data)
    return <QueryPending query={status} rows={3} title={t("mobile.queryState.title.wearables")} />;
  const v = status.data;
  const first = v.athleteName.split(" ")[0] ?? v.athleteName;
  const busy = connect.isPending || confirm.isPending;

  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    // The words on this screen are older than the server's (ACA-934): say so in the member's
    // language; agreeing again needs the updated app.
    if (stableErrorCode(e) === "wearables_consent_wording_changed") {
      setError(t("error.code.wearables_consent_wording_changed"));
      return;
    }
    setError(isApiError(e) ? e.message : t("mobile.auth.error.generic"));
  };

  const submit = async () => {
    setError(null);
    if (!agreed) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setError(t("mobile.footbar.connect.consentNeeded"));
      return;
    }
    try {
      const start = await connect.mutateAsync({
        athleteId,
        consent: true,
        // The version of the words above, recorded with the consent (ACA-934).
        shownTextVersion: FOOTBAR_CONSENT_TEXT_VERSION,
      });
      let state = start.state;
      if (!start.sandbox) {
        // ASWebAuthenticationSession / Custom Tab: an ephemeral session, so no Footbar cookie
        // lingers on a shared family phone.
        const res = await WebBrowser.openAuthSessionAsync(start.authorizeUrl, returnUrl(), {
          preferEphemeralSession: true,
        });
        if (res.type !== "success") {
          setError(t("mobile.footbar.connect.cancelled"));
          return;
        }
        const returned = Linking.parse(res.url).queryParams?.state;
        if (typeof returned !== "string" || !returned) {
          setError(t("mobile.footbar.connect.unfinished"));
          return;
        }
        state = returned;
      }
      const view = await confirm.mutateAsync({ athleteId, state });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t("mobile.footbar.connect.connected"),
        description: view.sessionCount
          ? t("mobile.footbar.connect.imported", { count: view.sessionCount, name: first })
          : t("mobile.footbar.connect.newSessions", { name: first }),
      });
      router.back();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <ScrollView {...refresh} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>{t("mobile.footbar.connect.title")}</Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.footbar.connect.with", { academy: v.academyName, name: first })}
        </Text>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.footbar.connect.whatShared")}</Eyebrow>
        <View className="gap-3 rounded-md border border-border bg-surface p-4">
          <Point icon={Activity}>{t("mobile.footbar.connect.pointStats")}</Point>
          <Point icon={Star}>{t("mobile.footbar.connect.pointRating", { name: first })}</Point>
          <Point icon={Watch}>{t("mobile.footbar.connect.pointTrackers", { name: first })}</Point>
          <Point icon={Clock}>{t("mobile.footbar.connect.pointDisconnect")}</Point>
          <Point icon={Trash2}>
            {t("mobile.footbar.connect.pointRetention", { academy: v.academyName })}
          </Point>
        </View>
      </View>

      {v.canConnect ? (
        <ListGroup className="rounded-md">
          <SwitchRow
            testID="footbar.connect.agree"
            switchTestID="footbar.connect.switch"
            title={t("mobile.footbar.connect.agreeTitle", { name: first })}
            description={t("mobile.footbar.connect.agreeDesc")}
            selected={agreed}
            onRowPress={() => {
              void Haptics.selectionAsync();
              setAgreed((a) => !a);
            }}
            onSelectedChange={setAgreed}
            rowAccessibilityLabel={t("mobile.footbar.connect.agreeA11y", {
              name: first,
              academy: v.academyName,
            })}
            accessibilityLabel={t("mobile.footbar.connect.consentSwitch")}
          />
        </ListGroup>
      ) : (
        <Text className="font-body text-sm text-muted">{v.blockedReason}</Text>
      )}

      {error ? <FormError>{error}</FormError> : null}

      {v.canConnect ? (
        <Button
          size="lg"
          testID="footbar.connect.continue"
          className="min-h-11"
          isDisabled={busy || !online}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.footbar.connect.continue")}
          accessibilityHint={agreed ? undefined : t("mobile.footbar.connect.continueHint")}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {busy ? t("mobile.footbar.connect.connecting") : t("mobile.footbar.connect.continue")}
          </Button.Label>
        </Button>
      ) : null}

      {v.canConnect && !online ? (
        <Text testID="footbar.connect.offline" className="font-body text-sm text-muted">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}

      <View className="flex-row items-center justify-center gap-1.5">
        <Icon as={ShieldCheck} size={14} color="muted" />
        <Text className="font-body text-xs text-muted">{t("mobile.footbar.connect.password")}</Text>
      </View>
    </ScrollView>
  );
}

function Point({ icon, children }: { icon: LucideIcon; children: ViewProps["children"] }) {
  return (
    <View className="flex-row gap-3">
      <View className="pt-0.5">
        <Icon as={icon} size={16} color="muted" />
      </View>
      <Text className="flex-1 font-body text-sm text-foreground">{children}</Text>
    </View>
  );
}
