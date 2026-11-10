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
import { Input, Label, PressableFeedback, TextField } from "heroui-native";
import { Nfc } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import { useToast } from "@/lib/toast";

/*
 * Front desk — access credentials: look up a holder's bands / cards and report one lost or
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
  const [holder, setHolder] = useState("");
  const holderId = holder.trim() || undefined;
  const list = useAccessCredentials(holderId, allowed);

  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          icon={Nfc}
          title={
            deskAllows ? t("mobile.credentials.noAccessTitle") : t("mobile.sharedDesk.actionOff")
          }
          description={deskAllows ? t("mobile.credentials.noAccessDescription") : undefined}
        />
      </View>
    );

  return (
    <Screen onRefresh={() => list.refetch()}>
      <TextField>
        <Label className="font-body-semibold">{t("mobile.credentials.holder")}</Label>
        <Input
          testID="credentials.holder"
          value={holder}
          onChangeText={setHolder}
          placeholder={t("mobile.credentials.holderPlaceholder")}
          autoCapitalize="none"
          autoCorrect={false}
          {...LTR_INPUT}
        />
      </TextField>
      <Section title={t("mobile.credentials.title")}>
        <QueryState query={list}>
          {(rows) =>
            rows.length ? (
              <View className="overflow-hidden rounded-md border border-border bg-surface">
                {rows.map((c, i) => (
                  <CredentialRow key={c.id} c={c} first={!i} canMove={canMove} />
                ))}
              </View>
            ) : (
              <Empty icon={Nfc} compact title={t("mobile.credentials.empty")} />
            )
          }
        </QueryState>
      </Section>
    </Screen>
  );
}

function CredentialRow({
  c,
  first,
  canMove,
}: {
  c: AccessCredential;
  first: boolean;
  canMove: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const lost = useReportAccessCredentialLost();
  const revoke = useRevokeAccessCredential();
  const busy = lost.isPending || revoke.isPending;
  const moves = canMove ? accessCredentialMoves(c.status) : [];

  const run = (move: AccessCredentialMove) => {
    const mutation = move === "reportLost" ? lost : revoke;
    mutation.mutate(
      { credentialId: c.id },
      {
        onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: t("mobile.credentials.moveFailed"),
            description: e instanceof Error ? e.message : undefined,
          }),
      },
    );
  };
  const confirm = (move: AccessCredentialMove) => {
    const lostMove = move === "reportLost";
    Alert.alert(
      t(
        lostMove
          ? "mobile.credentials.reportLost.title"
          : "mobile.credentials.revoke.title",
        { last4: c.uidLast4 },
      ),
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
    <View
      testID={`credentials.row.${c.id}`}
      className={`gap-2 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-base text-foreground">
            {t(c.kind === "nfc" ? "mobile.credentials.kind.nfc" : "mobile.credentials.kind.qr")}
            {" ••••"}
            {c.uidLast4}
          </Text>
          <Text className="font-body text-sm text-muted">
            {c.holderId} · {shortDate(c.createdAt.slice(0, 10))}
          </Text>
        </View>
        <Pill label={t(STATUS_LABEL[c.status])} tone={STATUS_TONE[c.status]} />
      </View>
      {moves.length ? (
        <View className="flex-row flex-wrap gap-2">
          {moves.map((m) => (
            <PressableFeedback
              key={m}
              testID={`credentials.${m}.${c.id}`}
              accessibilityRole="button"
              accessibilityLabel={t(
                m === "reportLost"
                  ? "mobile.credentials.reportLostLabel"
                  : "mobile.credentials.revokeLabel",
                { last4: c.uidLast4 },
              )}
              accessibilityState={{ busy }}
              isDisabled={busy}
              onPress={() => confirm(m)}
              className={`min-h-12 justify-center rounded-md border px-4 ${m === "revoke" ? "border-danger" : "border-border"}`}
            >
              <Text
                className={`font-body-semibold ${m === "revoke" ? "text-danger" : "text-foreground"}`}
              >
                {t(
                  m === "reportLost"
                    ? "mobile.credentials.reportLost.action"
                    : "mobile.credentials.revoke.action",
                )}
              </Text>
            </PressableFeedback>
          ))}
        </View>
      ) : null}
    </View>
  );
}
