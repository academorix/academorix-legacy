import { useTrack } from "@academorix/analytics/native";
import {
  SUPPORT_GRANT_DEFAULT_HOURS,
  SUPPORT_GRANT_HOURS,
  supportGrantSpan,
  SUPPORT_REASON_MAX,
  SUPPORT_REASON_MIN,
  type SupportGrant,
  type SupportGrantHours,
  type SupportGrantScope,
} from "@academorix/api";
import { useCreateSupportGrant, useRevokeSupportGrant } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button, ListGroup } from "heroui-native";
import { ShieldAlert } from "lucide-react-native";
import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Illustration } from "@/src/components/brand/illustration";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Title } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSignedIn } from "@/src/components/session/session";
import { FormField } from "@/src/components/ui/form-field";

/**
 * Grant support access (spec 046, criteria 1.1, 1.3, 1.6, 7.2): scope (the academy only for an
 * Academy Owner — the server refuses anyone else), 1 / 4 / 24 hours or 3 / 7 days (24 hours
 * preselected, 7 days the most: owner decision P-11), a reason of 10–500
 * characters and the Special Allowance, off by default and confirmed a second time naming the
 * data classes it opens. Afterwards: the grant's reference, its expiry and a revoke action.
 * A native formSheet.
 */
export default function GrantSupportAccess() {
  const { t, format } = useI18n();
  const { me } = useSignedIn();
  const create = useCreateSupportGrant();
  const revoke = useRevokeSupportGrant();
  const online = useIsOnline();
  const track = useTrack();
  const { toast } = useToast();
  // Presentation only: an owner is offered the academy; the server decides (1.4).
  const canGrantAcademy = me.consoleRole === "owner";
  const [scope, setScope] = useState<SupportGrantScope>("account");
  const [hours, setHours] = useState<SupportGrantHours>(SUPPORT_GRANT_DEFAULT_HOURS);
  const [reason, setReason] = useState("");
  const [special, setSpecial] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [created, setCreated] = useState<SupportGrant | null>(null);

  const length = reason.trim().length;
  const reasonInvalid = length < SUPPORT_REASON_MIN || length > SUPPORT_REASON_MAX;
  const when = (iso: string) => format.dateTime(iso, { dateStyle: "medium", timeStyle: "short" });

  // A second confirmation names what the Special Allowance opens (1.6).
  const toggleSpecial = (on: boolean) => {
    if (!on) return setSpecial(false);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("support.grant.specialConfirmTitle"), t("support.grant.specialConfirmBody"), [
      { text: t("support.mobile.cancel"), style: "cancel", onPress: () => setSpecial(false) },
      { text: t("support.grant.specialConfirm"), onPress: () => setSpecial(true) },
    ]);
  };

  const submit = async () => {
    setSubmitted(true);
    if (reasonInvalid) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const grant = await create.mutateAsync({ scope, hours, reason: reason.trim(), special });
      track("support_grant", {
        event: "created",
        scope: grant.scope,
        duration_hours: grant.hours,
        special: grant.special,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCreated(grant);
    } catch (e) {
      toastFailure(toast, t("support.mobile.failed"), e);
    }
  };

  const confirmRevoke = (grant: SupportGrant) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("support.grants.revoke"), t("support.grants.revokeConfirm"), [
      { text: t("support.mobile.cancel"), style: "cancel" },
      {
        text: t("support.grants.revoke"),
        style: "destructive",
        onPress: () =>
          void revoke.mutateAsync(grant.id).then(
            (g) => {
              track("support_grant", {
                event: "revoked",
                scope: g.scope,
                duration_hours: g.hours,
                special: g.special,
              });
              toastSuccess(toast, t("support.grants.revoked"));
              router.back();
            },
            (e: unknown) => toastFailure(toast, t("support.mobile.failed"), e),
          ),
      },
    ]);
  };

  if (created)
    return (
      <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
        <View accessible accessibilityRole="summary" className="items-center gap-3 pt-2">
          <Illustration name="security" width={160} />
          <Title className="text-center">{t("support.mobile.grant.createdTitle")}</Title>
          <Text className="text-center font-body text-base text-muted" selectable>
            {t("support.grant.created", { expiresAt: when(created.expiresAt), id: created.id })}
          </Text>
        </View>
        {created.canRevoke ? (
          <Button
            size="lg"
            variant="danger-soft"
            isDisabled={revoke.isPending || !online}
            onPress={() => confirmRevoke(created)}
            accessibilityLabel={t("support.grants.revoke")}
          >
            {revoke.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{t("support.grants.revoke")}</Button.Label>
          </Button>
        ) : null}
        {created.canRevoke && !online ? (
          <NeedsConnection testID="help-grant-revoke-offline" />
        ) : null}
        <Button
          size="lg"
          variant="secondary"
          onPress={() => router.back()}
          accessibilityLabel={t("support.mobile.done")}
        >
          <Button.Label className="font-body-semibold">{t("support.mobile.done")}</Button.Label>
        </Button>
      </ScrollView>
    );

  return (
    <FormScreen>
      <View className="gap-1">
        <Title>{t("support.grant.title")}</Title>
        <Text className="font-body text-sm text-muted">{t("support.grant.intro")}</Text>
      </View>

      {canGrantAcademy ? (
        <ChoiceGroup label={t("support.grant.scope")}>
          {(["account", "academy"] as const).map((s) => (
            <ChoiceChip
              key={s}
              label={t(`support.grant.scope.${s}`)}
              selected={scope === s}
              onPress={() => setScope(s)}
            />
          ))}
        </ChoiceGroup>
      ) : null}

      <ChoiceGroup label={t("support.grant.duration")}>
        {SUPPORT_GRANT_HOURS.map((h) => {
          const span = supportGrantSpan(h);
          return (
            <ChoiceChip
              key={h}
              label={
                span.unit === "days"
                  ? t("support.grant.days", { count: span.count })
                  : t("support.grant.hours", { count: span.count })
              }
              selected={hours === h}
              onPress={() => setHours(h)}
            />
          );
        })}
      </ChoiceGroup>

      <FormField
        label={t("support.grant.reason")}
        required
        multiline
        rows={4}
        invalid={submitted && reasonInvalid}
        error={t("support.mobile.grant.reasonInvalid")}
        value={reason}
        onChangeText={setReason}
        placeholder={t("support.grant.reasonHint")}
        inputProps={{
          accessibilityHint: t("support.grant.reasonHint"),
          maxLength: SUPPORT_REASON_MAX,
        }}
      />

      <ListGroup className="rounded-md">
        <SwitchRow
          title={t("support.grant.special")}
          description={t("support.grant.specialHint")}
          leading={<Icon as={ShieldAlert} size={20} color={special ? "warning" : "muted"} />}
          selected={special}
          onSelectedChange={toggleSpecial}
          accessibilityLabel={t("support.grant.special")}
        />
      </ListGroup>

      <Button
        size="lg"
        isDisabled={create.isPending || !online}
        onPress={() => void submit()}
        accessibilityLabel={t("support.grant.submit")}
      >
        {create.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t("support.grant.submit")}</Button.Label>
      </Button>
      {!online ? <NeedsConnection testID="help-grant-offline" /> : null}
    </FormScreen>
  );
}
