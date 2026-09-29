import type { MembershipAction } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useUpdateMembership } from "@academorix/api/react";
import type { Membership } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Button, useToast } from "heroui-native";
import { Settings2 } from "lucide-react-native";
import { Alert } from "react-native";

import { Icon } from "@/components/ui/icon";
import { shortDate } from "@/lib/format";

interface ActionCopy {
  menu: string;
  title: string;
  body: (name: string, m: Membership) => string;
  confirm: string;
  destructive?: boolean;
  done: (name: string) => string;
}

const COPY: Record<MembershipAction, ActionCopy> = {
  pause: {
    menu: "Pause membership",
    title: "Pause membership?",
    body: (n) =>
      `${n}'s billing pauses until you resume. Their place in the team isn't guaranteed while paused.`,
    confirm: "Pause",
    done: (n) => `${n}'s membership is paused`,
  },
  resume: {
    menu: "Resume membership",
    title: "Resume membership?",
    body: (n) => `Billing restarts for ${n} from the next period.`,
    confirm: "Resume",
    done: (n) => `${n}'s membership is active again`,
  },
  cancel_at_period_end: {
    menu: "Cancel at period end",
    title: "Cancel membership?",
    body: (n, m) =>
      `${n} keeps their place until ${shortDate(m.currentPeriodEnd)}, then the membership ends. You can undo this before then.`,
    confirm: "Cancel membership",
    destructive: true,
    done: (n) => `${n}'s membership will end at the period end`,
  },
  reactivate: {
    menu: "Keep membership",
    title: "Keep membership?",
    body: (n) => `${n}'s membership will continue and renew as normal.`,
    confirm: "Keep it",
    done: (n) => `${n}'s membership will continue`,
  },
};

/** Which actions the membership's current state allows (the server re-checks every one). */
export function availableActions(m: Membership): MembershipAction[] {
  if (m.cancelAtPeriodEnd) return m.status === "cancelled" ? [] : ["reactivate"];
  switch (m.status) {
    case "active":
      return ["pause", "cancel_at_period_end"];
    case "paused":
      return ["resume", "cancel_at_period_end"];
    case "trialing":
      return ["cancel_at_period_end"];
    default:
      return [];
  }
}

/**
 * F7 — the payer's membership controls (D5): pause / resume / cancel at period
 * end / reactivate, each behind a confirm. Render only when `isPayer`.
 */
export function MembershipActions({
  membership,
  childName,
}: {
  membership: Membership;
  childName: string;
}) {
  const m = useUpdateMembership();
  const { toast } = useToast();
  const actions = availableActions(membership);
  if (actions.length === 0) return null;

  const run = async (action: MembershipAction) => {
    try {
      await m.mutateAsync({ membershipId: membership.id, action });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: COPY[action].done(childName) });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: "Couldn't update membership",
        description: isApiError(e) || e instanceof Error ? e.message : "Something went wrong.",
      });
    }
  };

  const confirm = (action: MembershipAction) => {
    const c = COPY[action];
    Alert.alert(c.title, c.body(childName, membership), [
      { text: "Not now", style: "cancel" },
      {
        text: c.confirm,
        style: c.destructive ? "destructive" : "default",
        onPress: () => void run(action),
      },
    ]);
  };

  const openMenu = () =>
    Alert.alert(`${childName}'s membership`, undefined, [
      ...actions.map((a) => ({
        text: COPY[a].menu,
        style: (COPY[a].destructive ? "destructive" : "default") as "destructive" | "default",
        onPress: () => confirm(a),
      })),
      { text: "Close", style: "cancel" as const },
    ]);

  return (
    <Button
      size="sm"
      variant="secondary"
      isDisabled={m.isPending}
      onPress={openMenu}
      accessibilityLabel={`Manage ${childName}'s membership`}
    >
      <Icon as={Settings2} size={16} />
      <Button.Label className="font-body-semibold">Manage</Button.Label>
    </Button>
  );
}
