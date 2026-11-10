import {
  useDecidePersonLink,
  useMyAcademorixIds,
  useRevokePersonLink,
} from "@academorix/api/react";
import { NEVER_SHARED, type ShareField } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Check, Lock, SearchX, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Empty } from "@/components/ui/empty";
import { ListSkeleton, QueryState, usePullRefresh } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { NEVER_SHARED_KEY, PERSON_LINK_STATUS_KEY, SHARE_FIELD_KEY } from "@/lib/link-case-labels";

/**
 * The approval sheet (a native formSheet): another academy asks to link a child's
 * Academorix ID. The guardian — or the athlete, if an adult — ticks what may be shared
 * (a subset of what was asked) and approves, or declines. Medical and safeguarding are
 * shown locked: they can never be shared. An approved link can be revoked here any time.
 */
export default function LinkApprovalSheet() {
  const { t } = useI18n();
  const { linkId } = useLocalSearchParams<{ linkId: string }>();
  const q = useMyAcademorixIds();
  const r = q.data?.requests.find((x) => x.id === linkId);
  const decide = useDecidePersonLink();
  const revoke = useRevokePersonLink();
  const { toast } = useToast();
  const [fields, setFields] = useState<ShareField[] | null>(null);
  const refresh = usePullRefresh(() => q.refetch());

  if (!r)
    return q.data ? (
      <Empty
        icon={SearchX}
        title={t("mobile.idLink.notFound.title")}
        description={t("mobile.idLink.notFound.description")}
      />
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
  const selfDecides = r.decidedBy === "self";
  const who = r.athleteName.split(" ")[0] ?? "";

  const approve = async () => {
    try {
      await decide.mutateAsync({ linkId: r.id, approve: true, fields: chosen });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toastSuccess(
        toast,
        t("mobile.idLink.approved"),
        t("mobile.idLink.approvedBody", {
          academy: r.requesterTenantName,
          count: chosen.length,
        }),
      );
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.idLink.approveFailed"), e);
    }
  };
  const decline = async () => {
    try {
      await decide.mutateAsync({ linkId: r.id, approve: false });
      toastSuccess(
        toast,
        t("mobile.idLink.declined"),
        t("mobile.idLink.declinedBody", { academy: r.requesterTenantName }),
      );
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.idLink.declineFailed"), e);
    }
  };
  const confirmRevoke = () =>
    Alert.alert(
      t("mobile.idLink.stopTitle"),
      t("mobile.idLink.stopBody", { academy: r.requesterTenantName, athlete: r.athleteName }),
      [
        { text: t("mobile.idLink.keep"), style: "cancel" },
        {
          text: t("mobile.idLink.stop"),
          style: "destructive",
          onPress: () =>
            void revoke.mutateAsync({ linkId: r.id }).then(
              () => {
                toastSuccess(toast, t("mobile.idLink.stopped"));
                router.back();
              },
              (e: unknown) => toastFailure(toast, t("mobile.idLink.stopFailed"), e),
            ),
        },
      ],
    );

  const busy = decide.isPending || revoke.isPending;

  return (
    <ScrollView {...refresh} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>{r.requesterTenantName}</Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.idLink.wants", { athlete: r.athleteName, id: r.displayId })}
        </Text>
        <View className="mt-1 flex-row gap-2">
          <Pill
            label={t(PERSON_LINK_STATUS_KEY[r.status])}
            tone={
              r.status === "pending" ? "warning" : r.status === "approved" ? "success" : "neutral"
            }
          />
          {r.status === "pending" ? (
            <Text className="font-body text-xs text-muted">
              {t("mobile.idLink.answerBy", { date: shortDate(r.expiresAt.slice(0, 10)) })}
            </Text>
          ) : null}
        </View>
      </View>

      <View className="gap-1 rounded-md bg-surface-secondary p-4">
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          {t("mobile.idLink.reason")}
        </Text>
        <Text className="font-body text-base text-foreground">“{r.purpose}”</Text>
      </View>

      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-foreground">
          {r.canDecide
            ? selfDecides
              ? t("mobile.idLink.maySeeSelf")
              : t("mobile.idLink.maySee", { name: who })
            : r.status === "approved"
              ? t("mobile.idLink.shared")
              : t("mobile.idLink.askedFor")}
        </Text>
        <View className="gap-2" accessibilityRole="list">
          {r.requestedFields.map((f) => {
            const on = r.canDecide ? chosen.includes(f) : r.grantedFields.includes(f);
            return (
              <Pressable
                key={f}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: !r.canDecide }}
                accessibilityLabel={t(SHARE_FIELD_KEY[f])}
                disabled={!r.canDecide}
                onPress={() => toggle(f)}
                className={`flex-row items-center gap-3 rounded-md border px-4 py-3 ${on ? "border-foreground" : "border-border"}`}
              >
                <View
                  className={`size-5 items-center justify-center rounded ${on ? "bg-foreground" : "border border-border"}`}
                >
                  {on ? <Icon as={Check} size={14} color="background" strokeWidth={2.5} /> : null}
                </View>
                <Text className="font-body text-base text-foreground">{t(SHARE_FIELD_KEY[f])}</Text>
              </Pressable>
            );
          })}
          {NEVER_SHARED.map((n) => (
            <View
              key={n}
              accessible
              accessibilityLabel={t("mobile.idLink.neverSharedA11y", {
                item: t(NEVER_SHARED_KEY[n]),
              })}
              className="flex-row items-center gap-3 rounded-md border border-dashed border-border px-4 py-3 opacity-70"
            >
              <Icon as={Lock} size={18} color="muted" />
              <Text className="flex-1 font-body text-base text-muted">
                {t(NEVER_SHARED_KEY[n])}
              </Text>
              <Text className="font-body-semibold text-xs text-muted">
                {t("mobile.idLink.neverShared")}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <Callout tone="info" title={t("mobile.idLink.control.title")} icon={ShieldCheck}>
        {t("mobile.idLink.control.body", { academy: r.requesterTenantName })}
      </Callout>

      {r.canDecide ? (
        <View className="gap-3">
          <Button
            onPress={() => void approve()}
            isDisabled={busy || chosen.length === 0}
            accessibilityLabel={t("mobile.idLink.approveA11y", { count: chosen.length })}
          >
            {decide.isPending ? (
              <ButtonSpinner />
            ) : (
              <Button.Label>{t("mobile.idLink.approve", { count: chosen.length })}</Button.Label>
            )}
          </Button>
          <Button variant="secondary" onPress={() => void decline()} isDisabled={busy}>
            <Button.Label>{t("mobile.goals.decline.action")}</Button.Label>
          </Button>
          {chosen.length === 0 ? (
            <Text className="font-body text-xs text-muted">{t("mobile.idLink.tickOne")}</Text>
          ) : null}
        </View>
      ) : r.canRevoke ? (
        <Button variant="danger" onPress={confirmRevoke} isDisabled={busy}>
          {revoke.isPending ? (
            <ButtonSpinner />
          ) : (
            <Button.Label>{t("mobile.idLink.stop")}</Button.Label>
          )}
        </Button>
      ) : null}
    </ScrollView>
  );
}
