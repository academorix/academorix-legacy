import type {
  AccessCredential,
  AccessCredentialMove,
  AccessCredentialStatus,
} from "@academorix/api";
import { accessCredentialMoves } from "@academorix/api";
import {
  useAccessCredentials,
  useReportAccessCredentialLost,
  useRevokeAccessCredential,
} from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Button } from "heroui-native";
import { Nfc, QrCode } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Empty } from "@/src/components/ui/empty";
import { FormField } from "@/src/components/ui/form-field";
import { Icon } from "@/src/components/ui/icon";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { LTR_INPUT, useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * Front desk — access credentials (board MobileStaffDesk frame 4): look up a holder's bands / cards and report one lost or
 * revoke it, behind a confirm step. Listing needs `reception.use` or `reception.checkin`;
 * the moves need `reception.checkin`. Only the last 4 of a UID ever reaches the phone.
 */

const STATUS_LABEL: Record<AccessCredentialStatus, AcademorixMessageKey> = {
  issued: "mobile.credentials.status.issued",
  active: "mobile.credentials.status.active",
  lost: "mobile.credentials.status.lost",
  revoked: "mobile.credentials.status.revoked",
  replaced: "mobile.credentials.status.replaced",
};
const STATUS_TONE: Record<AccessCredentialStatus, Tone> = {
  issued: "info",
  active: "success",
  lost: "warning",
  revoked: "danger",
  replaced: "neutral",
};

export default function CredentialsScreen() {
  const { t } = useI18n();
  const deskAllows = deskActionAllowed(useSharedDesk(), "checkIn");
  const canSee = useCan("reception.use");
  const canMove = useCan("reception.checkin");
  const allowed = (canSee || canMove) && deskAllows;
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(canSee || canMove);
  const [holder, setHolder] = useState("");
  const holderId = holder.trim() || undefined;
  const list = useAccessCredentials(holderId ? { holderId } : {}, allowed);

  if (deskAllows && gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.credentials")} />;
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          illustration="primer-kiosk"
          testID="credentials.noAccess"
          title={
            deskAllows ? t("mobile.credentials.noAccessTitle") : t("mobile.sharedDesk.actionOff")
          }
          description={deskAllows ? t("mobile.credentials.noAccessDescription") : undefined}
        />
      </View>
    );

  return (
    <Screen onRefresh={() => list.refetch()} testID="credentials.screen">
      <ToneGlow testID="credentials.glow" height={240} />
      <Rise index={0}>
        <FormField
          label={t("mobile.credentials.holder")}
          labelClassName="font-body-semibold"
          testID="credentials.holder"
          value={holder}
          onChangeText={setHolder}
          placeholder={t("mobile.credentials.holderPlaceholder")}
          inputProps={{ autoCapitalize: "none", autoCorrect: false, ...LTR_INPUT }}
        />
      </Rise>
      <Section title={t("mobile.credentials.title")}>
        <QueryState query={list} title={t("mobile.queryState.title.credentials")}>
          {(rows) =>
            rows.length ? (
              <View className="gap-3">
                {rows.map((c, i) => (
                  <Rise key={c.id} index={Math.min(i + 1, 5)}>
                    <CredentialRow c={c} canMove={canMove} />
                  </Rise>
                ))}
              </View>
            ) : (
              <Empty
                compact
                illustration="primer-kiosk"
                testID="credentials.empty"
                title={t("mobile.credentials.empty")}
                description={t("mobile.desk.state.credentialsEmptyBody")}
              />
            )
          }
        </QueryState>
      </Section>
    </Screen>
  );
}

function CredentialRow({ c, canMove }: { c: AccessCredential; canMove: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const lost = useReportAccessCredentialLost();
  const revoke = useRevokeAccessCredential();
  const online = useIsOnline();
  const busy = lost.isPending || revoke.isPending;
  const moves = canMove ? accessCredentialMoves(c.status) : [];

  const run = (move: AccessCredentialMove) => {
    const mutation = move === "reportLost" ? lost : revoke;
    mutation.mutate(
      { credentialId: c.id },
      {
        onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
        onError: (e) => toastFailure(toast, t("mobile.credentials.moveFailed"), e),
      },
    );
  };
  const confirm = (move: AccessCredentialMove) => {
    const lostMove = move === "reportLost";
    Alert.alert(
      t(lostMove ? "mobile.credentials.reportLost.title" : "mobile.credentials.revoke.title", {
        last4: c.uidLast4,
      }),
      t(lostMove ? "mobile.credentials.reportLost.body" : "mobile.credentials.revoke.body"),
      [
        { text: t("mobile.visitors.cancel"), style: "cancel" },
        {
          text: t(
            lostMove
              ? "mobile.credentials.reportLost.confirm"
              : "mobile.credentials.revoke.confirm",
          ),
          style: "destructive",
          onPress: () => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            run(move);
          },
        },
      ],
    );
  };

  return (
    <StripeRow
      testID={`credentials.row.${c.id}`}
      stripe={false}
      title={`${t(c.kind === "nfc" ? "mobile.credentials.kind.nfc" : "mobile.credentials.kind.qr")} ••••${c.uidLast4}`}
      subtitle={`${c.holderId} · ${shortDate(c.createdAt.slice(0, 10))}`}
      leading={
        <View className="size-10 items-center justify-center rounded-md bg-surface-secondary">
          <Icon as={c.kind === "nfc" ? Nfc : QrCode} size={20} color="muted" />
        </View>
      }
      trailing={<Pill label={t(STATUS_LABEL[c.status])} tone={STATUS_TONE[c.status]} />}
      footer={
        moves.length ? (
          <View className="gap-2">
            {!online ? (
              <Text className="font-body text-sm text-muted" testID={`credentials.offline.${c.id}`}>
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}
            <View className="flex-row flex-wrap gap-2">
              {moves.map((m) => (
                <Button
                  key={m}
                  size="sm"
                  className="min-h-11"
                  variant={m === "revoke" ? "danger-soft" : "secondary"}
                  testID={`credentials.${m}.${c.id}`}
                  accessibilityLabel={t(
                    m === "reportLost"
                      ? "mobile.credentials.reportLostLabel"
                      : "mobile.credentials.revokeLabel",
                    { last4: c.uidLast4 },
                  )}
                  isDisabled={busy || !online}
                  onPress={() => confirm(m)}
                >
                  <Button.Label className="font-body-semibold">
                    {t(
                      m === "reportLost"
                        ? "mobile.credentials.reportLost.action"
                        : "mobile.credentials.revoke.action",
                    )}
                  </Button.Label>
                </Button>
              ))}
            </View>
          </View>
        ) : undefined
      }
    />
  );
}
