import { isApiError } from "@academorix/api";
import { useDisconnectFootbar, useFootbarStatus } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, PressableFeedback, Skeleton, Spinner, useToast } from "heroui-native";
import { ChevronRight, RefreshCw, TriangleAlert, Watch } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";
import { relativeFromNow } from "@/lib/format";
import { useRouteOn } from "@/lib/modules";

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
            label: "Footbar disconnected",
            description: keepImported
              ? `${first}'s imported stats are kept.`
              : `${first}'s imported stats were deleted.`,
          });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: "Couldn't disconnect",
            description: isApiError(e) ? e.message : "Something went wrong. Try again.",
          });
        },
      },
    );

  const askDisconnect = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      "Disconnect Footbar?",
      `New sessions stop importing for ${first}. Keep the stats already imported, or delete them?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Keep imported stats", onPress: () => doDisconnect(true) },
        { text: "Delete imported stats", style: "destructive", onPress: () => doDisconnect(false) },
      ],
    );
  };

  // Never linked (or revoked) and the viewer can't start it: one compact, muted row.
  if (!linked && !v.canConnect) {
    return (
      <View
        accessible
        accessibilityLabel={`Footbar isn't available for ${first}. ${v.blockedReason ?? ""}`}
        className="flex-row items-center gap-3 rounded-md border border-border px-4 py-3"
      >
        <Icon as={Watch} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          Footbar isn't available for {first}
          {v.blockedReason ? `: ${v.blockedReason}` : ""}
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
          Wore a Footbar tracker at training or on the weekend? Share {first}'s distance, sprints,
          shots and speed with {v.academyName} so coaches see the whole week.
          {v.status === "revoked" ? " The previous link was disconnected." : ""}
        </Text>
        <Button
          variant={primary ? "primary" : "secondary"}
          onPress={openConsent}
          accessibilityLabel={`Import ${first}'s Footbar stats`}
        >
          <Button.Label className="font-body-semibold">Import my Footbar stats</Button.Label>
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
          <Pill label="Reconnect needed" tone="warning" icon={TriangleAlert} />
        ) : (
          <Pill label="Connected" tone="success" />
        )}
      </View>

      {needsReconnect ? (
        <Text className="font-body text-sm text-foreground">
          {c?.statusReason ?? "Footbar stopped sharing. Sign in again to keep importing."}
        </Text>
      ) : null}

      <View className="flex-row gap-6">
        <View className="gap-0.5">
          <Text className="font-body text-xs text-muted">Sessions</Text>
          <DataNum className="text-base">{v.sessionCount}</DataNum>
        </View>
        <View className="gap-0.5">
          <Text className="font-body text-xs text-muted">Last sync</Text>
          <DataNum className="text-base">
            {c?.lastSyncAt ? relativeFromNow(c.lastSyncAt) : "Not yet"}
          </DataNum>
        </View>
      </View>

      {v.sessionCount > 0 ? (
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel={`View ${first}'s ${v.sessionCount} Footbar sessions`}
          onPress={openSessions}
          className="flex-row items-center justify-between rounded-md bg-surface-secondary px-3 py-2.5"
        >
          <Text className="font-body-semibold text-sm text-link">View sessions</Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableFeedback>
      ) : null}

      {v.canConnect ? (
        <View className="gap-2">
          {needsReconnect ? (
            <Button
              variant={primary ? "primary" : "secondary"}
              onPress={openConsent}
              accessibilityLabel={`Reconnect ${first}'s Footbar`}
            >
              <Icon as={RefreshCw} size={16} color={primary ? "accent-foreground" : "foreground"} />
              <Button.Label className="font-body-semibold">Reconnect</Button.Label>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onPress={askDisconnect}
            isDisabled={disconnect.isPending}
            accessibilityLabel={`Disconnect ${first}'s Footbar`}
          >
            {disconnect.isPending ? <Spinner size="sm" /> : null}
            <Button.Label className="font-body-semibold">Disconnect</Button.Label>
          </Button>
        </View>
      ) : v.blockedReason ? (
        <Text className="font-body text-xs text-muted">{v.blockedReason}</Text>
      ) : null}
    </Card>
  );
}

function Header() {
  return (
    <View className="flex-row items-center gap-2">
      <Icon as={Watch} size={18} color="muted" />
      <Heading className="text-base">Footbar</Heading>
    </View>
  );
}
