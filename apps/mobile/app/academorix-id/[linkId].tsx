import {
  useDecidePersonLink,
  useMyAcademorixIds,
  useRevokePersonLink,
} from "@academorix/api/react";
import {
  NEVER_SHARED,
  NEVER_SHARED_LABEL,
  PERSON_LINK_STATUS_LABEL,
  SHARE_FIELD_LABEL,
  type ShareField,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, useToast } from "heroui-native";
import { Check, Lock, SearchX, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Empty } from "@/components/ui/empty";
import { ListSkeleton, QueryState } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * The approval sheet (a native formSheet): another academy asks to link a child's
 * Academorix ID. The guardian — or the athlete, if an adult — ticks what may be shared
 * (a subset of what was asked) and approves, or declines. Medical and safeguarding are
 * shown locked: they can never be shared. An approved link can be revoked here any time.
 */
export default function LinkApprovalSheet() {
  const { linkId } = useLocalSearchParams<{ linkId: string }>();
  const q = useMyAcademorixIds();
  const r = q.data?.requests.find((x) => x.id === linkId);
  const decide = useDecidePersonLink();
  const revoke = useRevokePersonLink();
  const { toast } = useToast();
  const [fields, setFields] = useState<ShareField[] | null>(null);

  if (!r)
    return q.data ? (
      <Empty icon={SearchX} title="Request not found" description="It may have been withdrawn." />
    ) : (
      // Loading, or the registry answered an error (switched off = "not available yet").
      <QueryState query={q} skeleton={<ListSkeleton rows={4} />}>
        {() => null}
      </QueryState>
    );
  const chosen = fields ?? [...r.requestedFields];
  const toggle = (f: ShareField) => {
    void Haptics.selectionAsync();
    setFields(chosen.includes(f) ? chosen.filter((x) => x !== f) : [...chosen, f]);
  };
  const who = r.decidedBy === "self" ? "you" : r.athleteName.split(" ")[0];

  const approve = async () => {
    try {
      await decide.mutateAsync({ linkId: r.id, approve: true, fields: chosen });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toastSuccess(
        toast,
        "Link approved",
        `${r.requesterTenantName} can see ${chosen.length} item${chosen.length === 1 ? "" : "s"}`,
      );
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't approve", e);
    }
  };
  const decline = async () => {
    try {
      await decide.mutateAsync({ linkId: r.id, approve: false });
      toastSuccess(toast, "Declined", `${r.requesterTenantName} sees nothing`);
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't decline", e);
    }
  };
  const confirmRevoke = () =>
    Alert.alert(
      "Stop sharing?",
      `${r.requesterTenantName} will no longer see anything about ${r.athleteName}.`,
      [
        { text: "Keep sharing", style: "cancel" },
        {
          text: "Stop sharing",
          style: "destructive",
          onPress: () =>
            void revoke.mutateAsync({ linkId: r.id }).then(
              () => {
                toastSuccess(toast, "Sharing stopped");
                router.back();
              },
              (e: unknown) => toastFailure(toast, "Couldn't stop sharing", e),
            ),
        },
      ],
    );

  const busy = decide.isPending || revoke.isPending;

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>{r.requesterTenantName}</Title>
        <Text className="font-body text-sm text-muted">
          wants to link {r.athleteName}'s Academorix ID · {r.displayId}
        </Text>
        <View className="mt-1 flex-row gap-2">
          <Pill
            label={PERSON_LINK_STATUS_LABEL[r.status]}
            tone={
              r.status === "pending" ? "warning" : r.status === "approved" ? "success" : "neutral"
            }
          />
          {r.status === "pending" ? (
            <Text className="font-body text-xs text-muted">
              Answer by {shortDate(r.expiresAt.slice(0, 10))}
            </Text>
          ) : null}
        </View>
      </View>

      <View className="gap-1 rounded-md bg-surface-secondary p-4">
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          Their reason
        </Text>
        <Text className="font-body text-base text-foreground">“{r.purpose}”</Text>
      </View>

      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-foreground">
          {r.canDecide
            ? `What may they see about ${who === "you" ? "you" : who}?`
            : r.status === "approved"
              ? "Shared"
              : "They asked for"}
        </Text>
        <View className="gap-2" accessibilityRole="list">
          {r.requestedFields.map((f) => {
            const on = r.canDecide ? chosen.includes(f) : r.grantedFields.includes(f);
            return (
              <Pressable
                key={f}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: !r.canDecide }}
                accessibilityLabel={SHARE_FIELD_LABEL[f]}
                disabled={!r.canDecide}
                onPress={() => toggle(f)}
                className={`flex-row items-center gap-3 rounded-md border px-4 py-3 ${on ? "border-foreground" : "border-border"}`}
              >
                <View
                  className={`size-5 items-center justify-center rounded ${on ? "bg-foreground" : "border border-border"}`}
                >
                  {on ? <Icon as={Check} size={14} color="background" strokeWidth={2.5} /> : null}
                </View>
                <Text className="font-body text-base text-foreground">{SHARE_FIELD_LABEL[f]}</Text>
              </Pressable>
            );
          })}
          {NEVER_SHARED.map((n) => (
            <View
              key={n}
              accessible
              accessibilityLabel={`${NEVER_SHARED_LABEL[n]}: never shared`}
              className="flex-row items-center gap-3 rounded-md border border-dashed border-border px-4 py-3 opacity-70"
            >
              <Icon as={Lock} size={18} color="muted" />
              <Text className="flex-1 font-body text-base text-muted">{NEVER_SHARED_LABEL[n]}</Text>
              <Text className="font-body-semibold text-xs text-muted">Never shared</Text>
            </View>
          ))}
        </View>
      </View>

      <Callout tone="info" title="You stay in control" icon={ShieldCheck}>
        Approving shares only the ticked items with {r.requesterTenantName}. You can stop sharing
        any time from this screen, and the academy is told. Every view of the shared record is
        logged.
      </Callout>

      {r.canDecide ? (
        <View className="gap-3">
          <Button
            onPress={() => void approve()}
            isDisabled={busy || chosen.length === 0}
            accessibilityLabel={`Approve sharing ${chosen.length} items`}
          >
            {decide.isPending ? (
              <ButtonSpinner />
            ) : (
              <Button.Label>Approve {chosen.length ? `(${chosen.length})` : ""}</Button.Label>
            )}
          </Button>
          <Button variant="secondary" onPress={() => void decline()} isDisabled={busy}>
            <Button.Label>Decline</Button.Label>
          </Button>
          {chosen.length === 0 ? (
            <Text className="font-body text-xs text-muted">
              Tick at least one item to approve, or decline.
            </Text>
          ) : null}
        </View>
      ) : r.canRevoke ? (
        <Button variant="danger" onPress={confirmRevoke} isDisabled={busy}>
          {revoke.isPending ? <ButtonSpinner /> : <Button.Label>Stop sharing</Button.Label>}
        </Button>
      ) : null}
    </ScrollView>
  );
}
