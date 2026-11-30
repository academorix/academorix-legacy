import { useTrack } from "@academorix/analytics/native";
import type { SupportGrant, SupportGrantStatus } from "@academorix/api";
import { useRevokeSupportGrant, useSupportGrants } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { KeyRound, ShieldCheck } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

const TONE: Record<SupportGrantStatus, Tone> = {
  active: "warning",
  revoked: "neutral",
  expired: "neutral",
};

/**
 * Support access given (spec 046, criterion 2.2): each grant's status, how often support entered,
 * the last action, and "Revoke" for an active grant (`canRevoke` is the server's answer).
 * Pull to refresh.
 */
export default function SupportAccess() {
  const { t } = useI18n();
  const grants = useSupportGrants();

  return (
    <Screen onRefresh={() => grants.refetch()}>
      <QueryState query={grants} title={t("mobile.queryState.title.supportAccess")}>
        {(list) =>
          list.length === 0 ? (
            <Empty
              icon={ShieldCheck}
              title={t("support.grants.empty")}
              description={t("mobile.ai.state.supportAccessEmptyBody")}
              actionLabel={t("support.help.grantAccess")}
              onAction={() => router.push("/help/grant")}
            />
          ) : (
            <View className="gap-3">
              {list.map((g) => (
                <GrantCard key={g.id} grant={g} />
              ))}
              <Button
                variant="secondary"
                onPress={() => router.push("/help/grant")}
                accessibilityLabel={t("support.help.grantAccess")}
              >
                <Button.Label className="font-body-semibold">
                  {t("support.help.grantAccess")}
                </Button.Label>
              </Button>
            </View>
          )
        }
      </QueryState>
    </Screen>
  );
}

function GrantCard({ grant: g }: { grant: SupportGrant }) {
  const { t, format } = useI18n();
  const revoke = useRevokeSupportGrant();
  const online = useIsOnline();
  const track = useTrack();
  const { toast } = useToast();
  const when = (iso: string) => format.dateTime(iso, { dateStyle: "medium", timeStyle: "short" });

  const status = t(`support.grants.status.${g.status}`);
  const scope = t(`support.grant.scope.${g.scope}`);
  const timing =
    g.status === "active"
      ? t("support.grants.expires", { time: when(g.expiresAt) })
      : t("support.grants.ended", { time: when(g.endedAt ?? g.expiresAt) });
  const sessions = t("support.grants.sessions", { count: g.activity.sessions });
  const last = g.activity.lastActionAt
    ? t("support.grants.lastAction", { time: format.relative(g.activity.lastActionAt) })
    : null;

  const confirmRevoke = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("support.grants.revoke"), t("support.grants.revokeConfirm"), [
      { text: t("support.mobile.cancel"), style: "cancel" },
      {
        text: t("support.grants.revoke"),
        style: "destructive",
        onPress: () =>
          void revoke.mutateAsync(g.id).then(
            (r) => {
              track("support_grant", {
                event: "revoked",
                scope: r.scope,
                duration_hours: r.hours,
                special: r.special,
              });
              toastSuccess(toast, t("support.grants.revoked"));
            },
            (e: unknown) => toastFailure(toast, t("support.mobile.failed"), e),
          ),
      },
    ]);
  };

  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-4">
      <View
        accessible
        accessibilityLabel={[scope, status, timing, g.reason, sessions, last]
          .filter(Boolean)
          .join(". ")}
        className="gap-2"
      >
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 flex-row items-center gap-2">
            <Icon as={KeyRound} size={18} color="muted" />
            <Text className="flex-1 font-heading-semibold text-base text-foreground">{scope}</Text>
          </View>
          <Pill label={status} tone={TONE[g.status]} />
        </View>
        <Text className="font-body text-sm text-foreground" numberOfLines={3}>
          {memberText(g.reason)}
        </Text>
        <Text className="font-body text-sm text-muted">{timing}</Text>
        <Text className="font-body text-sm text-muted">{sessions}</Text>
        {last ? <Text className="font-body text-sm text-muted">{last}</Text> : null}
        {g.special ? (
          <View className="self-start">
            <Pill label={t("support.grants.special")} tone="warning" />
          </View>
        ) : null}
      </View>
      {g.status === "active" && g.canRevoke ? (
        <>
          <Button
            size="sm"
            variant="danger-soft"
            className="min-h-11"
            isDisabled={revoke.isPending || !online}
            onPress={confirmRevoke}
            accessibilityLabel={`${t("support.grants.revoke")}, ${scope}`}
          >
            {revoke.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{t("support.grants.revoke")}</Button.Label>
          </Button>
          {!online ? <NeedsConnection testID={`help-access-offline-${g.id}`} /> : null}
        </>
      ) : null}
    </View>
  );
}
