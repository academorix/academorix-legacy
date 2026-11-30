import {
  useDecidePersonLink,
  useMyAcademorixIds,
  useRevokePersonLink,
} from "@academorix/api/react";
import { NEVER_SHARED, type ShareField } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock, SearchX, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { Callout } from "@/src/components/safety/callout";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CheckField } from "@/src/components/ui/check-field";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Empty } from "@/src/components/ui/empty";
import { ListSkeleton, QueryState, usePullRefresh } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Face } from "@/src/components/ui/staff-avatar";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  NEVER_SHARED_KEY,
  PERSON_LINK_STATUS_KEY,
  SHARE_FIELD_KEY,
} from "@/src/functions/link-case-labels.function";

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

  const [firstName = "", ...restName] = r.athleteName.trim().split(/\s+/);

  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="academorixId.link.glow" height={220} />
      <ScrollView
        {...refresh}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        testID="academorixId.link.screen"
      >
        <Rise index={0} className="gap-1">
          <Title>{r.requesterTenantName}</Title>
          <View className="mt-1 flex-row items-center gap-3">
            <Face kind="household" size="sm" firstName={firstName} lastName={restName.join(" ")} />
            <Text className="min-w-0 flex-1 font-body text-sm text-muted">
              {t("mobile.idLink.wantsShort", { athlete: r.athleteName })}
            </Text>
          </View>
          <View className="mt-2">
            <CodeDisplay
              testID="academorixId.link.code"
              code={r.displayId}
              label={t("mobile.idLink.codeLabel", { name: r.athleteName })}
            />
          </View>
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
        </Rise>

        <Rise index={1} className="gap-1 rounded-md border border-border bg-surface p-4">
          <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
            {t("mobile.idLink.reason")}
          </Text>
          <Text className="font-body text-base text-foreground">“{r.purpose}”</Text>
        </Rise>

        <Rise index={2} className="gap-2">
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
                <CheckField
                  key={f}
                  checked={on}
                  onCheckedChange={() => toggle(f)}
                  accessibilityLabel={t(SHARE_FIELD_KEY[f])}
                  isDisabled={!r.canDecide}
                  className={`rounded-md border px-4 py-3 ${on ? "border-foreground" : "border-border"}`}
                >
                  <Text className="font-body text-base text-foreground">
                    {t(SHARE_FIELD_KEY[f])}
                  </Text>
                </CheckField>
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
        </Rise>

        <Rise index={3}>
          <Callout tone="info" title={t("mobile.idLink.control.title")} icon={ShieldCheck}>
            {t("mobile.idLink.control.body", { academy: r.requesterTenantName })}
          </Callout>
        </Rise>

        {r.canDecide ? (
          <View className="gap-3">
            <Button
              testID="academorixId.link.approve"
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
            <Button
              testID="academorixId.link.decline"
              variant="secondary"
              onPress={() => void decline()}
              isDisabled={busy}
              accessibilityLabel={t("mobile.goals.decline.action")}
            >
              <Button.Label>{t("mobile.goals.decline.action")}</Button.Label>
            </Button>
            {chosen.length === 0 ? (
              <Text className="font-body text-xs text-muted">{t("mobile.idLink.tickOne")}</Text>
            ) : null}
          </View>
        ) : r.canRevoke ? (
          <Button
            testID="academorixId.link.stop"
            variant="danger-soft"
            onPress={confirmRevoke}
            isDisabled={busy}
            accessibilityLabel={t("mobile.idLink.stop")}
          >
            {revoke.isPending ? (
              <ButtonSpinner />
            ) : (
              <Button.Label>{t("mobile.idLink.stop")}</Button.Label>
            )}
          </Button>
        ) : null}
      </ScrollView>
    </View>
  );
}
