import type { CreateAthleteResult } from "@academorix/api";
import { useFlag, useQuickAddAthlete } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, type Input } from "heroui-native";
import { DoorOpen } from "lucide-react-native";
import { useState, type ComponentProps } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { BusyButton } from "@/src/components/ui/busy-button";
import { Empty } from "@/src/components/ui/empty";
import { OpenInConsoleRow } from "@/src/components/staff/open-in-console-row";
import { FormField } from "@/src/components/ui/form-field";
import { FormScreen } from "@/src/components/ui/form-screen";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import {
  EMPTY_REGISTER_DRAFT,
  quickAddBody,
  QUICK_ADD_WRITE,
  REGISTER_STEPS,
  stepIssues,
  type RegisterDraft,
  type RegisterStep,
} from "@/src/functions/desk-register.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { useStaffTaskDone } from "@/src/functions/staff-task.function";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useToast } from "@/src/functions/toast.function";

/*
 * Register an athlete at the desk (spec 054 wave 2): child, guardian, review, on the staff
 * quick-add endpoint (`athletes.create`, plan limit and duplicate check run on the server). There
 * is no medical notes field here on purpose; the guardian receives the family invite and fills
 * the rest in after claiming it.
 */

const TITLE: Record<RegisterStep, AcademorixMessageKey> = {
  child: "mobile.desk.register.step.child",
  guardian: "mobile.desk.register.step.guardian",
  review: "mobile.desk.register.step.review",
};

export default function DeskRegisterScreen() {
  const { t } = useI18n();
  const { toast } = useToast();
  const allowed = useCan("athletes.create");
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(allowed);
  const add = useQuickAddAthlete(QUICK_ADD_WRITE);
  const online = useIsOnline();
  const [step, setStep] = useState<RegisterStep>("child");
  const [draft, setDraft] = useState<RegisterDraft>(EMPTY_REGISTER_DRAFT);
  const [tried, setTried] = useState(false);
  // The server's answer after a registration: the new athlete and, with a plan chosen, the first invoice.
  const taskDone = useStaffTaskDone();
  const [openedAt] = useState(() => Date.now());
  const [registered, setRegistered] = useState<CreateAthleteResult | null>(null);
  // The same gate as the payment screen itself: capability flag, server permission, shared-desk policy.
  const paymentsOn = useFlag("frontDesk.mobilePayments");
  const payPerm = useCan("payments.record_desk");
  const deskPolicy = useSharedDesk();
  const canPay = paymentsOn && payPerm && deskActionAllowed(deskPolicy, "payments");
  const set = <K extends keyof RegisterDraft>(k: K, v: RegisterDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  if (gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.desk")} />;
  if (!allowed)
    return (
      // A full screen on the app background, like the desk's other no-access frames.
      <View className="flex-1 bg-background">
        <Empty
          icon={DoorOpen}
          testID="desk.register.noAccess"
          title={t("mobile.desk.register.noAccessTitle")}
          description={t("mobile.desk.register.noAccessDescription")}
        />
      </View>
    );

  const index = REGISTER_STEPS.indexOf(step);
  const issues = stepIssues(step, draft);
  const has = (i: string) => tried && (issues as string[]).includes(i);

  const next = () => {
    if (issues.length) {
      setTried(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    setTried(false);
    void Haptics.selectionAsync();
    setStep(REGISTER_STEPS[index + 1]!);
  };

  const submit = () =>
    add.mutate(quickAddBody(draft) as Parameters<typeof add.mutate>[0], {
      onSuccess: (result) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setRegistered(result);
        taskDone("athlete_registered", openedAt);
        toast.show({
          variant: "success",
          label: t("mobile.desk.register.done"),
          description: t("mobile.desk.register.doneDesc", { name: draft.firstName.trim() }),
        });
      },
      onError: (e) => toastFailure(toast, t("mobile.desk.register.failed"), e),
    });

  // After a registration the cashier chooses what comes next (spec 054 8.5): take the first payment,
  // open the record in the console, or go back to the desk. Nothing here recomputes a permission.
  if (registered) {
    const invoice = registered.invoice;
    return (
      <FormScreen background contentClassName="gap-5 px-5 pb-10 pt-4">
        <View className="gap-1" accessibilityRole="header">
          <Eyebrow>{t("mobile.desk.register.done")}</Eyebrow>
          <Title>{t("mobile.desk.register.nextTitle")}</Title>
        </View>
        <Text className="font-body text-base text-foreground" testID="desk.register.doneDesc">
          {t("mobile.desk.register.doneDesc", { name: registered.athlete.firstName })}
        </Text>
        <View className="gap-3" testID="desk.register.next.actions">
          {invoice && canPay ? (
            <Button
              size="lg"
              testID="desk.register.takePayment"
              accessibilityLabel={t("mobile.desk.action.payment")}
              onPress={() => {
                void Haptics.selectionAsync();
                router.replace({
                  pathname: "/staff/payment",
                  params: {
                    payerUserId: invoice.payerUserId as string,
                    name: `${registered.athlete.firstName} ${registered.athlete.lastName}`.trim(),
                  },
                });
              }}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.desk.action.payment")}
              </Button.Label>
            </Button>
          ) : null}
          <OpenInConsoleRow target={{ kind: "athlete", id: registered.athlete.id }} first />
          <Button
            size="lg"
            variant="secondary"
            testID="desk.register.toDesk"
            accessibilityLabel={t("mobile.desk.register.toDesk")}
            onPress={() => router.back()}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.register.toDesk")}
            </Button.Label>
          </Button>
        </View>
      </FormScreen>
    );
  }

  return (
    <FormScreen background contentClassName="gap-5 px-5 pb-10 pt-4">
      <View className="gap-1" accessibilityRole="header">
        <Eyebrow>
          {t("mobile.desk.register.stepOf", { step: index + 1, total: REGISTER_STEPS.length })}
        </Eyebrow>
        <Title>{t(TITLE[step])}</Title>
      </View>

      {step === "child" ? (
        <View className="gap-4">
          <Field
            label={t("mobile.desk.register.firstName")}
            value={draft.firstName}
            onChange={(v) => set("firstName", v)}
            error={has("name") && !draft.firstName.trim()}
            testID="desk.register.firstName"
            autoComplete="given-name"
          />
          <Field
            label={t("mobile.desk.register.lastName")}
            value={draft.lastName}
            onChange={(v) => set("lastName", v)}
            error={has("name") && !draft.lastName.trim()}
            testID="desk.register.lastName"
            autoComplete="family-name"
          />
          <Field
            label={t("mobile.desk.register.dateOfBirth")}
            hint={t("mobile.desk.register.dateOfBirthHint")}
            value={draft.dateOfBirth}
            onChange={(v) => set("dateOfBirth", v.replace(/[^\d-]/g, "").slice(0, 10))}
            error={has("dateOfBirth")}
            testID="desk.register.dateOfBirth"
            keyboardType="numbers-and-punctuation"
            placeholder={t("mobile.staff.clearance.datePlaceholder")}
          />
          <View className="gap-2">
            <Eyebrow className="px-1">{t("mobile.desk.register.gender")}</Eyebrow>
            <View className="flex-row gap-2" accessibilityRole="radiogroup">
              <FilterChip
                label={t("mobile.desk.register.male")}
                selected={draft.gender === "male"}
                onPress={() => set("gender", "male")}
              />
              <FilterChip
                label={t("mobile.desk.register.female")}
                selected={draft.gender === "female"}
                onPress={() => set("gender", "female")}
              />
            </View>
            {has("gender") ? <Problem text={t("mobile.desk.register.genderRequired")} /> : null}
          </View>
        </View>
      ) : null}

      {step === "guardian" ? (
        <View className="gap-4">
          <Field
            label={t("mobile.desk.register.guardianEmail")}
            hint={t("mobile.desk.register.guardianEmailHint")}
            value={draft.guardianEmail}
            onChange={(v) => set("guardianEmail", v)}
            error={has("email")}
            testID="desk.register.guardianEmail"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
          <Field
            label={t("mobile.desk.register.guardianFirstName")}
            value={draft.guardianFirstName}
            onChange={(v) => set("guardianFirstName", v)}
            testID="desk.register.guardianFirstName"
            autoComplete="given-name"
          />
          <Field
            label={t("mobile.desk.register.guardianLastName")}
            value={draft.guardianLastName}
            onChange={(v) => set("guardianLastName", v)}
            testID="desk.register.guardianLastName"
            autoComplete="family-name"
          />
        </View>
      ) : null}

      {step === "review" ? (
        <View className="gap-3" testID="desk.register.review">
          <Row
            label={t("mobile.desk.register.step.child")}
            value={`${draft.firstName.trim()} ${draft.lastName.trim()}`}
          />
          <Row label={t("mobile.desk.register.dateOfBirth")} value={draft.dateOfBirth} />
          <Row
            label={t("mobile.desk.register.gender")}
            value={t(
              draft.gender === "female"
                ? "mobile.desk.register.female"
                : "mobile.desk.register.male",
            )}
          />
          <Row label={t("mobile.desk.register.guardianEmail")} value={draft.guardianEmail.trim()} />
          <Text className="font-body text-sm text-muted">
            {t("mobile.desk.register.noMedical")}
          </Text>
        </View>
      ) : null}

      {step === "review" && !online ? (
        <Text className="font-body text-sm text-muted" testID="desk.register.offline">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      <View className="flex-row gap-3">
        {index > 0 ? (
          <Button
            className="flex-1"
            variant="secondary"
            isDisabled={add.isPending}
            accessibilityLabel={t("mobile.desk.register.back")}
            testID="desk.register.back"
            onPress={() => setStep(REGISTER_STEPS[index - 1]!)}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.register.back")}
            </Button.Label>
          </Button>
        ) : null}
        {step === "review" ? (
          <BusyButton
            busy={add.isPending}
            className="flex-1"
            size="lg"
            isDisabled={add.isPending || !online}
            accessibilityLabel={t("mobile.desk.register.submit")}
            testID="desk.register.submit"
            onPress={submit}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.register.submit")}
            </Button.Label>
          </BusyButton>
        ) : (
          <Button
            className="flex-1"
            size="lg"
            accessibilityLabel={t("mobile.desk.register.next")}
            testID="desk.register.next"
            onPress={next}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.register.next")}
            </Button.Label>
          </Button>
        )}
      </View>
    </FormScreen>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <Text accessibilityRole="alert" className="px-1 font-body text-sm text-danger">
      {text}
    </Text>
  );
}

function Field({
  label,
  hint,
  value,
  onChange,
  error,
  testID,
  ...input
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
  testID: string;
} & Pick<
  ComponentProps<typeof Input>,
  "keyboardType" | "autoCapitalize" | "autoComplete" | "placeholder"
>) {
  const { t } = useI18n();
  return (
    <FormField
      label={label}
      testID={testID}
      value={value}
      onChangeText={onChange}
      error={error ? t("mobile.desk.register.fieldInvalid") : null}
      replaceDescription
      {...(hint ? { description: hint } : {})}
      accessibilityLabel={label}
      inputClassName="font-body"
      inputProps={{ autoCorrect: false, style: { minHeight: 48 }, ...input }}
    />
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-0.5 rounded-md border border-border bg-surface p-3">
      <Eyebrow>{label}</Eyebrow>
      <Text className="font-body-semibold text-base text-foreground">{value}</Text>
    </View>
  );
}
