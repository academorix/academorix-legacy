import {
  isApiError,
  newIdempotencyKey,
  type HandoverChecks,
  type HandoverDraft,
} from "@academorix/api";
import { useFlag, useHandoverDraft, useSendHandover } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { ClipboardCheck, MapPin, ShieldAlert } from "lucide-react-native";
import { useRef, useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { Callout } from "@/src/components/safety/callout";
import { outcomeOfError } from "@/src/components/shop/checkout-attempt";
import {
  CHECK_ORDER,
  NO_CHECKS,
  canSendHandover,
  type CheckKey,
} from "@/src/components/staff/handover-model";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CheckField } from "@/src/components/ui/check-field";
import { Empty } from "@/src/components/ui/empty";
import { FormField } from "@/src/components/ui/form-field";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryState } from "@/src/components/ui/screen";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useModuleOn } from "@/src/functions/modules.function";

/*
 * Hand over at the end of a shift (ACA-1507; board console-recognition IdeaShiftHandoverPhone frame 1
 * "Hand over at the end of a shift"): who takes over (the next person at the venue, suggested by the
 * server, or the next shift), the four checks, a note, the line that keeps a child's health out of it,
 * and one primary "Hand over to Karim". The shift is the server's answer (`handoverDraft`); the author
 * is the session. A child's health in the note is refused by the server and its message shown here.
 * One idempotency key per attempt, kept while the same body is sent again after no answer.
 */

const CHECK_LABEL: Record<CheckKey, AcademorixMessageKey> = {
  keysReturned: "mobile.staff.handover.check.keysReturned",
  pickupsDone: "mobile.staff.handover.check.pickupsDone",
  issueReported: "mobile.staff.handover.check.issueReported",
  equipmentBack: "mobile.staff.handover.check.equipmentBack",
};

export default function HandoverScreen() {
  const { t } = useI18n();
  const flagOn = useFlag("workforce.handover") === true;
  const moduleOn = useModuleOn("workforce");
  const on = flagOn && moduleOn;
  const draft = useHandoverDraft(null, on);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.staff.handover.title") }} />
      <FormScreen
        body="screen"
        testID="handover.root"
        onRefresh={() => draft.refetch()}
        contentClassName="pt-4"
      >
        {!on ? (
          <Empty
            testID="handover.off"
            icon={ShieldAlert}
            title={t("mobile.staff.handover.off")}
            description={t("mobile.staff.handover.offBody")}
          />
        ) : (
          <QueryState query={draft} title={t("mobile.staff.handover.loadFailed")}>
            {(d) =>
              d.shift ? (
                <HandoverForm draft={d} shift={d.shift} />
              ) : (
                <Empty
                  testID="handover.noShift"
                  icon={ClipboardCheck}
                  title={t("mobile.staff.handover.noShift")}
                  description={t("mobile.staff.handover.noShiftBody")}
                />
              )
            }
          </QueryState>
        )}
      </FormScreen>
    </>
  );
}

type Shift = NonNullable<HandoverDraft["shift"]>;

function HandoverForm({ draft, shift }: { draft: HandoverDraft; shift: Shift }) {
  const { t } = useI18n();
  const online = useIsOnline();
  const send = useSendHandover();
  const [toStaffId, setTo] = useState<string | null>(draft.suggestedToStaffId);
  const [checks, setChecks] = useState<HandoverChecks>(NO_CHECKS);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // One key per body: a retry of the same hand-over after no answer reuses it.
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const place = shift.venueName ?? t("mobile.staff.handover.theVenue");
  const toName = draft.nextPeople.find((p) => p.staffId === toStaffId)?.name ?? null;
  const ready = canSendHandover({
    hasShift: true,
    online,
    pending: send.isPending,
    note,
    noteMax: draft.noteMax,
  });

  const submit = async () => {
    if (!ready) return;
    setError(null);
    const body = JSON.stringify({ shiftId: shift.id, toStaffId, checks, note: note.trim() });
    const key = attempt.current?.body === body ? attempt.current.key : newIdempotencyKey();
    attempt.current = { body, key };
    try {
      await send.mutateAsync({
        idempotencyKey: key,
        shiftId: shift.id,
        toStaffId,
        checks,
        note: note.trim() === "" ? null : note,
      });
      attempt.current = null;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDone(toName ?? "");
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // A final answer (4xx) ends this attempt; no answer keeps the key for a retry.
      if (outcomeOfError(e) === "refused") attempt.current = null;
      setError(isApiError(e) ? e.message : t("mobile.auth.error.generic"));
    }
  };

  if (done !== null)
    return (
      <View
        className="items-center gap-4 py-10"
        testID="handover.done"
        accessibilityLiveRegion="polite"
      >
        <SuccessTick label={t("mobile.staff.handover.sent")} onDone={() => router.back()} />
        <Text className="text-center font-heading text-2xl text-foreground">
          {t("mobile.staff.handover.sent")}
        </Text>
        <Text className="text-center font-body text-base text-muted">
          {done
            ? t("mobile.staff.handover.sentBody", { name: done })
            : t("mobile.staff.handover.sentBodyNext")}
        </Text>
      </View>
    );

  return (
    <View className="gap-5" testID="handover.form" pointerEvents={send.isPending ? "none" : "auto"}>
      <Rise index={0}>
        <View
          className="min-h-11 flex-row items-center gap-3 rounded-surface border border-border bg-surface px-3 py-3"
          accessible
          accessibilityLabel={t("mobile.staff.handover.shiftA11y", {
            place,
            time: time(shift.endsAt),
          })}
          testID="handover.shift"
        >
          <Icon as={MapPin} size={20} color="muted" />
          <View className="flex-1 gap-0.5">
            <Text className="font-body-semibold text-base text-foreground">
              {toName
                ? t("mobile.staff.handover.to", { name: toName })
                : t("mobile.staff.handover.toNext")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t("mobile.staff.handover.shiftLine", { place, time: time(shift.endsAt) })}
            </Text>
          </View>
        </View>
      </Rise>

      {draft.nextPeople.length > 0 ? (
        <Rise index={1}>
          <ChoiceGroup label={t("mobile.staff.handover.whoTakesOver")}>
            {draft.nextPeople.map((p) => (
              <ChoiceChip
                key={p.staffId}
                testID={`handover.to.${p.staffId}`}
                label={p.name ?? t("mobile.staff.handover.colleague")}
                selected={toStaffId === p.staffId}
                onPress={() => setTo(p.staffId)}
              />
            ))}
            <ChoiceChip
              testID="handover.to.next"
              label={t("mobile.staff.handover.nextShift")}
              selected={toStaffId === null}
              onPress={() => setTo(null)}
            />
          </ChoiceGroup>
        </Rise>
      ) : null}

      <Rise index={2}>
        <View className="overflow-hidden rounded-surface border border-border bg-surface">
          {CHECK_ORDER.map((key, i) => (
            <CheckField
              key={key}
              testID={`handover.check.${key}`}
              checked={checks[key]}
              onCheckedChange={(v) => setChecks((c) => ({ ...c, [key]: v }))}
              accessibilityLabel={t(CHECK_LABEL[key])}
              className={`min-h-11 flex-row items-center gap-3 px-3 py-3 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <Text className="flex-1 font-body text-base text-foreground">
                {t(CHECK_LABEL[key])}
              </Text>
            </CheckField>
          ))}
        </View>
      </Rise>

      <Rise index={3}>
        <View className="gap-2">
          <FormField
            label={t("mobile.staff.handover.note")}
            testID="handover.note"
            value={note}
            onChangeText={setNote}
            multiline
            rows={4}
            placeholder={t("mobile.staff.handover.notePlaceholder")}
            description={t("mobile.staff.handover.noHealth")}
            error={
              note.trim().length > draft.noteMax
                ? t("mobile.staff.handover.noteTooLong", { max: draft.noteMax })
                : null
            }
            inputProps={{ maxLength: draft.noteMax + 200 }}
          />
        </View>
      </Rise>

      {!online ? (
        <Callout
          testID="handover.offline"
          tone="warning"
          title={t("mobile.staff.handover.offline")}
        >
          {t("mobile.staff.handover.offlineBody")}
        </Callout>
      ) : null}

      {error ? (
        <Callout
          testID="handover.error"
          tone="danger"
          role="alert"
          title={t("mobile.staff.handover.failed")}
        >
          {error}
        </Callout>
      ) : null}

      <Button
        testID="handover.submit"
        size="lg"
        isDisabled={!ready}
        onPress={() => void submit()}
        accessibilityLabel={
          toName
            ? t("mobile.staff.handover.send", { name: toName })
            : t("mobile.staff.handover.sendNext")
        }
      >
        {send.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {send.isPending
            ? t("mobile.staff.handover.sending")
            : toName
              ? t("mobile.staff.handover.send", { name: toName })
              : t("mobile.staff.handover.sendNext")}
        </Button.Label>
      </Button>
    </View>
  );
}
