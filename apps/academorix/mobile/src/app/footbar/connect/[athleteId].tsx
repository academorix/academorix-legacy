import { isApiError, stableErrorCode } from "@academorix/api";
import {
  useConfirmFootbarConnect,
  useConnectFootbar,
  useFootbarStatus,
} from "@academorix/api/react";
import { FOOTBAR_CONSENT_TEXT_VERSION, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button, ListGroup } from "heroui-native";
import { Activity, Clock, ShieldCheck, Star, Trash2, Watch } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View, type ViewProps } from "react-native";
import type { LucideIcon } from "lucide-react-native";

import { useToast } from "@/src/functions/toast.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { QueryPending, usePullRefresh } from "@/src/components/ui/screen";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { FormError } from "@/src/components/ui/form-field";
import {
  FamilyConsentChildNotice,
  useFamilyConsentLocked,
} from "@/src/components/family-consent/child-consent-notice";
import {
  footbarConnectOutcome,
  footbarReturnedError,
} from "@/src/functions/footbar-connect.function";

/** Where our server's Footbar callback sends the browser back to (the app scheme in every build). */
const returnUrl = () => Linking.createURL("integrations/footbar/connected");

/**
 * Consent step before connecting Footbar: what is shared with the academy, a consent switch
 * that must be on, then "Continue to Footbar". In sandbox (fixtures) the connection is
 * confirmed directly; otherwise the Footbar sign-in opens in an auth session and the state it
 * returns is confirmed. The toast says what really happened (`footbarConnectOutcome`): connected
 * only when no error came back and the server says connected; a family consent refusal from the
 * callback or any failed attempt says nothing was shared. A native formSheet route.
 */
export default function FootbarConnectSheet() {
  const { t } = useI18n();
  const tn = useTn();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const status = useFootbarStatus(athleteId);
  const connect = useConnectFootbar();
  const confirm = useConfirmFootbarConnect();
  const { toast } = useToast();
  const online = useIsOnline();
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = usePullRefresh(() => status.refetch());
  // First-use family consent (owner decision 27 Nov 2026): until it stands for this child the
  // server refuses the connection, so the sheet says why instead of offering it.
  const familyLocked = useFamilyConsentLocked(athleteId);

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
      let returnedError: string | null = null;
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
        const query = Linking.parse(res.url).queryParams;
        returnedError = footbarReturnedError(query);
        const returned = query?.state;
        if (!returnedError && (typeof returned !== "string" || !returned)) {
          setError(t("mobile.footbar.connect.unfinished"));
          return;
        }
        if (typeof returned === "string" && returned) state = returned;
      }
      // A refused or failed attempt came back with an error: nothing to confirm.
      const view = returnedError ? null : await confirm.mutateAsync({ athleteId, state });
      const outcome = footbarConnectOutcome({ returnedError, status: view?.status });
      if (outcome !== "connected" || view === null) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.footbar.connect.notShared"),
          description:
            outcome === "family_consent"
              ? t("mobile.footbar.connect.familyConsentRequired", { name: first })
              : t("mobile.footbar.connect.unfinished"),
        });
        return;
      }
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
          {tn("mobile.footbar.connect.with", { academy: v.academyName, name: first })}
        </Text>
      </View>

      <FamilyConsentChildNotice athleteId={athleteId} testID="footbar.connect.familyConsent" />

      <View className="gap-3">
        <Eyebrow className="px-1">{tn("mobile.footbar.connect.whatShared")}</Eyebrow>
        <View className="gap-3 rounded-md border border-border bg-surface p-4">
          <Point icon={Activity}>{tn("mobile.footbar.connect.pointStats")}</Point>
          <Point icon={Star}>{tn("mobile.footbar.connect.pointRating", { name: first })}</Point>
          <Point icon={Watch}>{tn("mobile.footbar.connect.pointTrackers", { name: first })}</Point>
          <Point icon={Clock}>{tn("mobile.footbar.connect.pointDisconnect")}</Point>
          <Point icon={Trash2}>
            {tn("mobile.footbar.connect.pointRetention", { academy: v.academyName })}
          </Point>
        </View>
      </View>

      {familyLocked ? null : v.canConnect ? (
        <ListGroup className="rounded-md">
          <SwitchRow
            testID="footbar.connect.agree"
            switchTestID="footbar.connect.switch"
            title={tn("mobile.footbar.connect.agreeTitle", { name: first })}
            description={tn("mobile.footbar.connect.agreeDesc")}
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

      {v.canConnect && !familyLocked ? (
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

      {v.canConnect && !familyLocked && !online ? (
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
