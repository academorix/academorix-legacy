import type { MembershipAction } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useUpdateMembership } from "@academorix/api/react";
import type { Membership } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Button } from "heroui-native";
import { Settings2 } from "lucide-react-native";
import { Alert } from "react-native";

import { useToast } from "@/lib/toast";
import { Icon } from "@/components/ui/icon";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

interface ActionCopy {
  menu: AcademorixMessageKey;
  heading: AcademorixMessageKey;
  body: AcademorixMessageKey;
  confirm: AcademorixMessageKey;
  destructive?: boolean;
  done: AcademorixMessageKey;
}

const COPY: Record<MembershipAction, ActionCopy> = {
  pause: {
    menu: "mobile.family.membership.pause.menu",
    heading: "mobile.family.membership.pause.title",
    body: "mobile.family.membership.pause.body",
    confirm: "mobile.family.membership.pause.confirm",
    done: "mobile.family.membership.pause.done",
  },
  resume: {
    menu: "mobile.family.membership.resume.menu",
    heading: "mobile.family.membership.resume.title",
    body: "mobile.family.membership.resume.body",
    confirm: "mobile.family.membership.resume.confirm",
    done: "mobile.family.membership.resume.done",
  },
  cancel_at_period_end: {
    menu: "mobile.family.membership.cancel.menu",
    heading: "mobile.family.membership.cancel.title",
    body: "mobile.family.membership.cancel.body",
    confirm: "mobile.family.membership.cancel.confirm",
    destructive: true,
    done: "mobile.family.membership.cancel.done",
  },
  reactivate: {
    menu: "mobile.family.membership.reactivate.menu",
    heading: "mobile.family.membership.reactivate.title",
    body: "mobile.family.membership.reactivate.body",
    confirm: "mobile.family.membership.reactivate.confirm",
    done: "mobile.family.membership.reactivate.done",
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
  const { t } = useI18n();
  const m = useUpdateMembership();
  const { toast } = useToast();
  const actions = availableActions(membership);
  if (actions.length === 0) return null;

  const run = async (action: MembershipAction) => {
    try {
      await m.mutateAsync({ membershipId: membership.id, action });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t(COPY[action].done, { name: childName }) });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: t("mobile.family.membership.updateFailed"),
        description:
          isApiError(e) || e instanceof Error ? e.message : t("mobile.family.membership.wentWrong"),
      });
    }
  };

  const confirm = (action: MembershipAction) => {
    const c = COPY[action];
    Alert.alert(
      t(c.heading),
      t(c.body, { name: childName, date: shortDate(membership.currentPeriodEnd) }),
      [
        { text: t("mobile.family.membership.notNow"), style: "cancel" },
        {
          text: t(c.confirm),
          style: c.destructive ? "destructive" : "default",
          onPress: () => void run(action),
        },
      ],
    );
  };

  const openMenu = () =>
    Alert.alert(t("mobile.family.membership.menuTitle", { name: childName }), undefined, [
      ...actions.map((a) => ({
        text: t(COPY[a].menu),
        style: (COPY[a].destructive ? "destructive" : "default") as "destructive" | "default",
        onPress: () => confirm(a),
      })),
      { text: t("mobile.family.membership.close"), style: "cancel" as const },
    ]);

  return (
    <Button
      size="sm"
      variant="secondary"
      isDisabled={m.isPending}
      onPress={openMenu}
      accessibilityLabel={t("mobile.family.membership.manageA11y", { name: childName })}
    >
      <Icon as={Settings2} size={16} />
      <Button.Label className="font-body-semibold">
        {t("mobile.family.membership.manage")}
      </Button.Label>
    </Button>
  );
}
