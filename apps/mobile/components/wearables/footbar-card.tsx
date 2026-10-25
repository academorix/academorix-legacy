import { isApiError } from "@academorix/api";
import { useDisconnectFootbar, useFootbarStatus } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, PressableFeedback, Skeleton, Spinner } from "heroui-native";
import { ChevronRight, RefreshCw, TriangleAlert, Watch } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";
import { blockedReasonText } from "./blocked-reason";

/** Brand name — not translated. */
const FOOTBAR = "Footbar";

/** Wearables: not offered (nor fetched) where its module is off in this environment. */
export function FootbarCard(props: {
  athleteId: Id<"athlete">;
  primary?: boolean;
  hideUnlessLinked?: boolean;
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
 */
function FootbarCardBody({
  athleteId,
  primary = true,
  hideUnlessLinked = false,
}: {
  athleteId: Id<"athlete">;
  primary?: boolean;
  hideUnlessLinked?: boolean;
}) {
  const q = useFootbarStatus(athleteId);
  const disconnect = useDisconnectFootbar();
  const { toast } = useToast();
  const { t } = useI18n();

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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.wearables.footbar.disconnectFailed"),
            description: isApiError(e) ? e.message : t("mobile.wearables.footbar.genericError"),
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
    return (
      <View
        accessible
        accessibilityLabel={t("mobile.wearables.footbar.unavailableA11y", {
          name: first,
          reason: v.blockedReason ? blockedReasonText(t, v.blockedReason) : "",
        })}
        className="flex-row items-center gap-3 rounded-md border border-border px-4 py-3"
      >
        <Icon as={Watch} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          {v.blockedReason
            ? t("mobile.wearables.footbar.unavailableWithReason", {
                name: first,
                reason: blockedReasonText(t, v.blockedReason),
              })
            : t("mobile.wearables.footbar.unavailable", { name: first })}
        </Text>
      </View>
    );
  }

  // Not connected / revoked, and the viewer may connect.
  if (!linked) {
    return (
      <Card className="gap-3">
        <Header />
        <Text className="font-body text-sm text-muted">
          {t("mobile.wearables.footbar.intro", {
            name: first,
            academy: v.academyName,
            revoked: v.status === "revoked" ? "yes" : "no",
          })}
        </Text>
        <Button
          variant={primary ? "primary" : "secondary"}
          onPress={openConsent}
          accessibilityLabel={t("mobile.wearables.footbar.importA11y", { name: first })}
          className="h-auto min-h-12 py-2"
        >
          <Button.Label numberOfLines={2} className="text-center font-body-semibold">
            {t("mobile.wearables.footbar.import")}
          </Button.Label>
        </Button>
      </Card>
    );
  }

  const c = v.connection;
  const needsReconnect = v.status === "needs_reconnect";
  return (
    <Card className="gap-3">
      <View className="flex-row items-center justify-between gap-3">
        <Header />
        {needsReconnect ? (
          <Pill label={t("mobile.wearables.reconnectNeeded")} tone="warning" icon={TriangleAlert} />
        ) : (
          <Pill label={t("mobile.wearables.footbar.connected")} tone="success" />
        )}
      </View>

      {needsReconnect ? (
        <Text className="font-body text-sm text-foreground">
          {c?.statusReason ?? t("mobile.wearables.footbar.stoppedSharing")}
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
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel={t("mobile.wearables.footbar.viewSessionsA11y", {
            name: first,
            count: v.sessionCount,
          })}
          onPress={openSessions}
          className="flex-row items-center justify-between rounded-md bg-surface-secondary px-3 py-2.5"
        >
          <Text className="font-body-semibold text-sm text-link">
            {t("mobile.wearables.footbar.viewSessions")}
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableFeedback>
      ) : null}

      {v.canConnect ? (
        <View className="gap-2">
          {needsReconnect ? (
            <Button
              variant={primary ? "primary" : "secondary"}
              onPress={openConsent}
              accessibilityLabel={t("mobile.wearables.footbar.reconnectA11y", { name: first })}
            >
              <Icon as={RefreshCw} size={16} color={primary ? "accent-foreground" : "foreground"} />
              <Button.Label className="font-body-semibold">
                {t("mobile.wearables.footbar.reconnect")}
              </Button.Label>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onPress={askDisconnect}
            isDisabled={disconnect.isPending}
            accessibilityLabel={t("mobile.wearables.footbar.disconnectA11y", { name: first })}
          >
            {disconnect.isPending ? <Spinner size="sm" /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.wearables.footbar.disconnect")}
            </Button.Label>
          </Button>
        </View>
      ) : v.blockedReason ? (
        <Text className="font-body text-xs text-muted">{blockedReasonText(t, v.blockedReason)}</Text>
      ) : null}
    </Card>
  );
}

function Header() {
  return (
    <View className="flex-row items-center gap-2">
      <Icon as={Watch} size={18} color="muted" />
      <Heading className="text-base">{FOOTBAR}</Heading>
    </View>
  );
}
