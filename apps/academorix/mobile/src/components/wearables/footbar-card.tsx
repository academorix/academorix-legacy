import { useDisconnectFootbar, useFootbarStatus } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { router } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";
import { ChevronRight, RefreshCw, TriangleAlert, Watch } from "lucide-react-native";
import type { ReactNode } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { relativeFromNow } from "@/src/functions/format.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

/** Brand name — not translated. */
const FOOTBAR = "Footbar";

/** Wearables: not offered (nor fetched) where its module is off in this environment. */
export function FootbarCard(props: {
  athleteId: Id<"athlete">;
  primary?: boolean;
  hideUnlessLinked?: boolean;
  /** A sport key: the card's programme stripe. None = the accent. */
  programme?: string | null;
  /** Position in the screen's arrival order; given, the card rises in once it has something to show. */
  index?: number;
}) {
  return useRouteOn("/footbar") ? <FootbarCardBody {...props} /> : null;
}

/**
 * "Import my Footbar stats" — one athlete's Footbar link. Every state comes from the server's
 * `WearableConnectionView`: `canConnect` / `blockedReason` decide whether the viewer may start
 * or manage the link; the card never recomputes that. Connecting goes through the consent
 * sheet (`/footbar/connect/[athleteId]`).
 *
 * `primary` = the connect action is this view's one volt action (off where the screen already
 * has one). `hideUnlessLinked` = render nothing until a link exists (coach profile view).
 * The card is a stripe row (programme stripe, watch icon, state pill); its numbers are plain.
 */
function FootbarCardBody({
  athleteId,
  primary = true,
  hideUnlessLinked = false,
  programme,
  index,
}: {
  athleteId: Id<"athlete">;
  primary?: boolean;
  hideUnlessLinked?: boolean;
  programme?: string | null;
  index?: number;
}) {
  const tone = programme ? programmeOf(programme) : undefined;
  const rise = (el: ReactNode) => (index === undefined ? el : <Rise index={index}>{el}</Rise>);
  const q = useFootbarStatus(athleteId);
  const disconnect = useDisconnectFootbar();
  const { toast } = useToast();
  const { t } = useI18n();
  const online = useIsOnline();

  if (q.isPending) return hideUnlessLinked ? null : <Skeleton className="h-28 w-full rounded-md" />;
  // A failed status read is not worth a full error state on a progress screen.
  if (!q.data) return null;
  const v = q.data;
  const first = v.athleteName.split(" ")[0] ?? v.athleteName;
  const linked = v.status === "connected" || v.status === "needs_reconnect";

  if (hideUnlessLinked && !linked) return null;

  const openConsent = () =>
    router.push({ pathname: "/footbar/connect/[athleteId]", params: { athleteId } });
  const openSessions = () =>
    router.push({ pathname: "/footbar/sessions/[athleteId]", params: { athleteId } });

  const doDisconnect = (keepImported: boolean) =>
    disconnect.mutate(
      { athleteId, keepImported },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: t("mobile.wearables.footbar.disconnected"),
            description: keepImported
              ? t("mobile.wearables.footbar.statsKept", { name: first })
              : t("mobile.wearables.footbar.statsDeleted", { name: first }),
          });
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.wearables.footbar.disconnectFailed"), e, {
            fallback: t("mobile.wearables.footbar.genericError"),
          });
        },
      },
    );

  const askDisconnect = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      t("mobile.wearables.footbar.disconnectConfirmTitle"),
      t("mobile.wearables.footbar.disconnectConfirmBody", { name: first }),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("mobile.wearables.footbar.keepStats"), onPress: () => doDisconnect(true) },
        {
          text: t("mobile.wearables.footbar.deleteStats"),
          style: "destructive",
          onPress: () => doDisconnect(false),
        },
      ],
    );
  };

  // Never linked (or revoked) and the viewer can't start it: one compact, muted row.
  if (!linked && !v.canConnect) {
    return rise(
      <View
        accessible
        accessibilityLabel={t("mobile.wearables.footbar.unavailableA11y", {
          name: first,
          reason: v.blockedReason ?? "",
        })}
        testID="footbar.unavailable"
        className="flex-row items-center gap-3 rounded-lg border border-border px-4 py-3"
      >
        <Icon as={Watch} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          {v.blockedReason
            ? t("mobile.wearables.footbar.unavailableWithReason", {
                name: first,
                reason: v.blockedReason,
              })
            : t("mobile.wearables.footbar.unavailable", { name: first })}
        </Text>
      </View>,
    );
  }

  // Not connected / revoked, and the viewer may connect.
  if (!linked) {
    return rise(
      <StripeRow
        testID="footbar.card"
        programme={tone}
        title={FOOTBAR}
        leading={<Icon as={Watch} size={20} color="muted" />}
      >
        <Text className="font-body text-sm text-muted">
          {t("mobile.wearables.footbar.intro", {
            name: first,
            academy: v.academyName,
            revoked: v.status === "revoked" ? "yes" : "no",
          })}
        </Text>
        <Button
          testID="footbar.import"
          variant={primary ? "primary" : "secondary"}
          className="min-h-11"
          isDisabled={!online}
          onPress={openConsent}
          accessibilityLabel={t("mobile.wearables.footbar.importA11y", { name: first })}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.wearables.footbar.import")}
          </Button.Label>
        </Button>
        {!online ? (
          <Text testID="footbar.import.offline" className="font-body text-sm text-muted">
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
      </StripeRow>,
    );
  }

  const c = v.connection;
  const needsReconnect = v.status === "needs_reconnect";
  return rise(
    <StripeRow
      testID="footbar.card"
      programme={tone}
      title={FOOTBAR}
      leading={<Icon as={Watch} size={20} color="muted" />}
      trailing={
        needsReconnect ? (
          <Pill label={t("mobile.wearables.reconnectNeeded")} tone="warning" icon={TriangleAlert} />
        ) : (
          <Pill label={t("mobile.wearables.footbar.connected")} tone="success" />
        )
      }
    >
      {needsReconnect ? (
        <Text className="font-body text-sm text-foreground">
          {c?.statusReason
            ? memberText(c.statusReason)
            : t("mobile.wearables.footbar.stoppedSharing")}
        </Text>
      ) : null}

      <View className="flex-row gap-6">
        <View className="gap-0.5">
          <Text className="font-body text-xs text-muted">
            {t("mobile.wearables.footbar.sessions")}
          </Text>
          <DataNum className="text-base">{v.sessionCount}</DataNum>
        </View>
        <View className="gap-0.5">
          <Text className="font-body text-xs text-muted">
            {t("mobile.wearables.footbar.lastSync")}
          </Text>
          <DataNum className="text-base">
            {c?.lastSyncAt ? relativeFromNow(c.lastSyncAt) : t("mobile.wearables.footbar.notYet")}
          </DataNum>
        </View>
      </View>

      {v.sessionCount > 0 ? (
        <PressableScale
          testID="footbar.sessions"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.wearables.footbar.viewSessionsA11y", {
            name: first,
            count: v.sessionCount,
          })}
          onPress={openSessions}
          className="min-h-11 flex-row items-center justify-between rounded-md bg-surface-secondary px-3 py-2.5"
        >
          <Text className="font-body-semibold text-sm text-link">
            {t("mobile.wearables.footbar.viewSessions")}
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableScale>
      ) : null}

      {v.canConnect ? (
        <View className="gap-2">
          {needsReconnect ? (
            <Button
              testID="footbar.reconnect"
              variant={primary ? "primary" : "secondary"}
              className="min-h-11"
              isDisabled={!online}
              onPress={openConsent}
              accessibilityLabel={t("mobile.wearables.footbar.reconnectA11y", { name: first })}
            >
              <Icon as={RefreshCw} size={16} color={primary ? "accent-foreground" : "foreground"} />
              <Button.Label className="font-body-semibold">
                {t("mobile.wearables.footbar.reconnect")}
              </Button.Label>
            </Button>
          ) : null}
          <BusyButton
            busy={disconnect.isPending}
            testID="footbar.disconnect"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onPress={askDisconnect}
            isDisabled={disconnect.isPending || !online}
            accessibilityLabel={t("mobile.wearables.footbar.disconnectA11y", { name: first })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.wearables.footbar.disconnect")}
            </Button.Label>
          </BusyButton>
          {!online ? (
            <Text testID="footbar.offline" className="font-body text-sm text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
        </View>
      ) : v.blockedReason ? (
        <Text className="font-body text-xs text-muted">{memberText(v.blockedReason)}</Text>
      ) : null}
    </StripeRow>,
  );
}
