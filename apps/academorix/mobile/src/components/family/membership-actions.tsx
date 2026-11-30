import type { MembershipAction } from "@academorix/api";
import { useUpdateMembership } from "@academorix/api/react";
import type { Membership } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { BottomSheet, Button } from "heroui-native";
import { ChevronRight, Settings2 } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useSheetAnnouncement } from "@/src/functions/announce.function";
import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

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
 * F7 — the payer's membership controls (D5): pause / resume / cancel at period end / reactivate,
 * each behind a confirm. Render only when `isPayer`. "Manage" opens one sheet: the allowed actions
 * as rows, then the picked action's confirm (what changes, one button; the destructive one in the
 * danger colour). The actions, their order and their server calls are unchanged.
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
  const online = useIsOnline();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<MembershipAction | null>(null);
  const sheetTitle = picked
    ? t(COPY[picked].heading)
    : t("mobile.family.membership.menuTitle", { name: childName });
  useSheetAnnouncement(open, sheetTitle);
  const actions = availableActions(membership);
  if (actions.length === 0) return null;

  const close = () => {
    setOpen(false);
    setPicked(null);
  };

  const run = async (action: MembershipAction) => {
    try {
      await m.mutateAsync({ membershipId: membership.id, action });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t(COPY[action].done, { name: childName }) });
    } catch (e) {
      toastFailure(toast, t("mobile.family.membership.updateFailed"), e, {
        fallback: t("mobile.family.membership.wentWrong"),
      });
    } finally {
      close();
    }
  };

  const c = picked ? COPY[picked] : null;
  const id = membership.id;

  return (
    <>
      <Button
        testID={`membership.${id}.manage`}
        size="sm"
        className="min-h-11"
        variant="secondary"
        isDisabled={m.isPending}
        onPress={() => setOpen(true)}
        accessibilityLabel={t("mobile.family.membership.manageA11y", { name: childName })}
      >
        <Icon as={Settings2} size={16} />
        <Button.Label className="font-body-semibold">
          {t("mobile.family.membership.manage")}
        </Button.Label>
      </Button>
      <BottomSheet
        isOpen={open}
        onOpenChange={(next: boolean) => {
          if (next) setOpen(true);
          else close();
        }}
      >
        <BottomSheet.Portal>
          <BottomSheet.Overlay />
          <BottomSheet.Content snapPoints={["50%"]} enableDynamicSizing={false}>
            <BottomSheetScrollView
              contentContainerClassName="gap-4 pb-8"
              showsVerticalScrollIndicator={false}
            >
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1 gap-1">
                  <BottomSheet.Title className="font-heading-semibold text-xl">
                    {sheetTitle}
                  </BottomSheet.Title>
                  {c ? (
                    <Text className="font-body text-sm text-muted">
                      {t(c.body, {
                        name: childName,
                        date: shortDate(membership.currentPeriodEnd),
                      })}
                    </Text>
                  ) : null}
                </View>
                <BottomSheet.Close />
              </View>
              {picked && c ? (
                <View className="gap-2">
                  <Button
                    testID={`membership.${id}.confirm.${picked}`}
                    size="lg"
                    variant={c.destructive ? "danger" : "primary"}
                    isDisabled={m.isPending || !online}
                    onPress={() => void run(picked)}
                    accessibilityLabel={t(c.confirm)}
                  >
                    {m.isPending ? <ButtonSpinner /> : null}
                    <Button.Label className="font-body-semibold">{t(c.confirm)}</Button.Label>
                  </Button>
                  {online ? null : (
                    <Text
                      testID={`membership.${id}.offline`}
                      className="px-1 font-body text-xs text-muted"
                    >
                      {t("mobile.offline.needsConnection")}
                    </Text>
                  )}
                  <Button
                    testID={`membership.${id}.notNow`}
                    size="lg"
                    variant="secondary"
                    isDisabled={m.isPending}
                    onPress={close}
                    accessibilityLabel={t("mobile.family.membership.notNow")}
                  >
                    <Button.Label className="font-body-semibold">
                      {t("mobile.family.membership.notNow")}
                    </Button.Label>
                  </Button>
                </View>
              ) : (
                <View className="overflow-hidden rounded-lg border border-border bg-surface">
                  {actions.map((a, i) => (
                    <PressableScale
                      key={a}
                      testID={`membership.${id}.action.${a}`}
                      accessibilityRole="button"
                      accessibilityLabel={t(COPY[a].menu)}
                      onPress={() => setPicked(a)}
                      className={`min-h-14 flex-row items-center gap-3 px-4 ${i > 0 ? "border-t border-border" : ""}`}
                    >
                      <Text
                        className={`flex-1 font-body-semibold text-base ${COPY[a].destructive ? "text-danger" : "text-foreground"}`}
                      >
                        {t(COPY[a].menu)}
                      </Text>
                      <Icon as={ChevronRight} mirror size={18} color="muted" />
                    </PressableScale>
                  ))}
                </View>
              )}
            </BottomSheetScrollView>
          </BottomSheet.Content>
        </BottomSheet.Portal>
      </BottomSheet>
    </>
  );
}
