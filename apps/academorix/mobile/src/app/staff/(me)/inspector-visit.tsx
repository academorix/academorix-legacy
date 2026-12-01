import {
  INSPECTION_REPRESENTATIVE_ROLES,
  stableErrorCode,
  type InspectionHandshakeConfirmation,
  type InspectionRepresentativeRole,
} from "@academorix/api";
import {
  useConfirmInspectionHandshake,
  useProveWorkforcePresenceMutation,
  useRequestWorkforcePresenceChallengeMutation,
} from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { ChoiceGroup } from "@/src/components/ui/choice-group";
import { CodeField } from "@/src/components/ui/code-field";
import { FormField } from "@/src/components/ui/form-field";
import { Notice } from "@/src/components/ui/notice";
import { Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { SuccessTick } from "@/src/components/ui/success-tick";
import {
  HANDSHAKE_CODE_LENGTH,
  REPRESENTATIVE_NAME_MAX,
  ROLE_LABEL_KEY,
  VISIT_PROBLEM_KEY,
  VISIT_REFUSAL_KEY,
  representativeNameOf,
  visitPresenceKey,
  visitProblems,
  visitRefusalOf,
  type VisitRefusal,
} from "@/src/components/app-error-screen/workforce/inspector-visit-model";
import { PresenceProofButton } from "@/src/components/app-error-screen/workforce/presence-proof-button";
import { useWorkPhone } from "@/src/components/app-error-screen/workforce/use-work-phone";
import { isWorkPhoneHere } from "@/src/components/app-error-screen/workforce/work-phone-model";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { useSignedIn } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

/*
 * Me › Confirm an inspector's visit (ACA-859, ACA-1975, ACA-2486): the person on duty types the
 * eight digits on the inspector's phone, says who they are for the record, and confirms. With an
 * approved work phone here (and the workforce module on) the press is "Confirm the visit with
 * Face ID": the phone proves the person is here and the inspector sees that yes and its time,
 * never the phone. Without one the visit is confirmed without the check. The academy is the
 * session's; whether this person may confirm is the server's answer (`inspections.confirm`).
 * A calm screen: no poster, no entrance motion; the code field is the calm variant.
 */

export default function InspectorVisitScreen() {
  const { t } = useI18n();
  const [done, setDone] = useState<InspectionHandshakeConfirmation | null>(null);
  return (
    <>
      <Stack.Screen
        options={{ title: t("mobile.workforce.visit.title"), headerLargeTitle: true }}
      />
      <Screen contentClassName="gap-6" testID="visit.root" keyboardShouldPersistTaps="handled">
        {done ? <VisitDone confirmation={done} /> : <VisitForm onDone={setDone} />}
      </Screen>
    </>
  );
}

function VisitForm({ onDone }: { onDone: (c: InspectionHandshakeConfirmation) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { me } = useSignedIn();
  const online = useIsOnline();
  const workforceOn = useModuleOn("workforce");
  const challenge = useRequestWorkforcePresenceChallengeMutation();
  const prove = useProveWorkforcePresenceMutation();
  const confirm = useConfirmInspectionHandshake();
  const [code, setCode] = useState("");
  const [name, setName] = useState(() => representativeNameOf(me.user));
  const [role, setRole] = useState<InspectionRepresentativeRole | null>(null);
  const [refusal, setRefusal] = useState<VisitRefusal | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const problems = visitProblems({ code, name, role });
  const ready = problems.length === 0;
  const first = problems[0];

  async function send(presenceProofId?: string) {
    if (running.current || role === null || !ready) return;
    running.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      const out = await confirm.mutateAsync({
        code,
        representative: { role, displayName: name.trim() },
        ...(presenceProofId ? { presenceProofId } : {}),
      });
      // The success state below is the one confirmation (no toast on top of it).
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onDone(out);
    } catch (e) {
      const why = visitRefusalOf(stableErrorCode(e));
      if (why === null) {
        toastFailure(toast, t("mobile.workforce.visit.failed"), e);
      } else {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setRefusal(why);
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <WorkPhoneGate>
      {(proofHere) => (
        <View className="gap-6">
          <Text className="px-1 font-body text-base leading-6 text-muted">
            {t("mobile.workforce.visit.intro")}
          </Text>
          <CodeField
            calm
            value={code}
            onChange={(v) => {
              setCode(v);
              setRefusal(null);
            }}
            length={HANDSHAKE_CODE_LENGTH}
            label={t("mobile.workforce.visit.codeLabel")}
            status={refusal === "code_invalid" ? "error" : "idle"}
            errorMessage={t(VISIT_REFUSAL_KEY.code_invalid)}
            disabled={busy}
            testID="visit.code"
          />
          <FormField
            label={t("mobile.workforce.visit.nameLabel")}
            labelClassName="font-body-semibold"
            testID="visit.name"
            accessibilityLabel={t("mobile.workforce.visit.nameLabel")}
            value={name}
            onChangeText={setName}
            inputClassName="font-body"
            inputProps={{ maxLength: REPRESENTATIVE_NAME_MAX, autoComplete: "name" }}
          />
          <ChoiceGroup
            label={t("mobile.workforce.visit.roleLabel")}
            showLabel
            testIDPrefix="visit.role"
            options={INSPECTION_REPRESENTATIVE_ROLES.map((r) => ({
              value: r,
              label: t(ROLE_LABEL_KEY[r]),
            }))}
            value={role}
            onChange={(next) => {
              const picked = INSPECTION_REPRESENTATIVE_ROLES.find((r) => r === next);
              if (picked) setRole(picked);
            }}
          />

          {refusal && refusal !== "code_invalid" ? (
            <Notice tone="warning" role="alert" liveRegion="polite" testID="visit.refusal">
              {t(VISIT_REFUSAL_KEY[refusal])}
            </Notice>
          ) : null}

          <View className="gap-3">
            {proofHere && workforceOn ? (
              <PresenceProofButton
                purpose="inspection_visit"
                requestChallenge={challenge.mutateAsync}
                submitProof={prove.mutateAsync}
                onProved={(proofId) => send(proofId)}
                isDisabled={busy || !ready}
                testID="visit.proof"
              />
            ) : null}
            <Button
              size="lg"
              variant={proofHere && workforceOn ? "secondary" : "primary"}
              testID="visit.confirm"
              accessibilityLabel={
                proofHere && workforceOn
                  ? t("mobile.workforce.visit.confirmWithoutCheck")
                  : t("mobile.workforce.visit.confirm")
              }
              accessibilityState={{ busy, disabled: busy || !ready || !online }}
              isDisabled={busy || !ready || !online}
              onPress={() => void send()}
            >
              {busy ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {proofHere && workforceOn
                  ? t("mobile.workforce.visit.confirmWithoutCheck")
                  : t("mobile.workforce.visit.confirm")}
              </Button.Label>
            </Button>
            {first && !busy ? (
              <Text
                maxFontSizeMultiplier={1.6}
                className="px-1 font-body text-sm text-muted"
                testID="visit.why"
              >
                {t(VISIT_PROBLEM_KEY[first])}
              </Text>
            ) : !online ? (
              <Text maxFontSizeMultiplier={1.6} className="px-1 font-body text-sm text-muted">
                {t("mobile.workforce.clock.offline")}
              </Text>
            ) : null}
          </View>
        </View>
      )}
    </WorkPhoneGate>
  );
}

/**
 * Reads the work phone only where the workforce module is on (the read answers `module_off`
 * otherwise) and hands down whether this phone can prove presence.
 */
function WorkPhoneGate({ children }: { children: (proofHere: boolean) => ReactNode }) {
  const workforceOn = useModuleOn("workforce");
  if (!workforceOn) return <>{children(false)}</>;
  return <WorkPhoneRead>{children}</WorkPhoneRead>;
}

function WorkPhoneRead({ children }: { children: (proofHere: boolean) => ReactNode }) {
  const phone = useWorkPhone();
  const proofHere = phone.capable && phone.state !== null && isWorkPhoneHere(phone.state);
  return <>{children(proofHere)}</>;
}

function VisitDone({ confirmation }: { confirmation: InspectionHandshakeConfirmation }) {
  const { t } = useI18n();
  return (
    <Card className="items-center gap-4 p-6">
      <SuccessTick label={t("mobile.workforce.visit.done.title")} testID="visit.tick" />
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        className="text-center font-body-semibold text-lg text-foreground"
        testID="visit.doneTitle"
      >
        {t("mobile.workforce.visit.done.title")}
      </Text>
      <Text maxFontSizeMultiplier={1.6} className="text-center font-body text-base text-muted">
        {t("mobile.workforce.visit.done.at", { time: time(confirmation.confirmedAt) })}
      </Text>
      <Text
        maxFontSizeMultiplier={1.6}
        className="text-center font-body text-sm text-muted"
        testID="visit.presence"
      >
        {t(visitPresenceKey(confirmation.presence))}
      </Text>
      <Button
        variant="secondary"
        testID="visit.close"
        accessibilityLabel={t("mobile.workforce.visit.done.close")}
        onPress={() => router.back()}
        className="self-stretch"
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.workforce.visit.done.close")}
        </Button.Label>
      </Button>
    </Card>
  );
}
