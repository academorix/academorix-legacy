import { isApiError } from "@academorix/api";
import { useQuickAddAthlete } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, Description, Input, Label, TextField } from "heroui-native";
import { DoorOpen } from "lucide-react-native";
import { useState, type ComponentProps } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Eyebrow, Title } from "@/components/ui/typography";
import {
  EMPTY_REGISTER_DRAFT,
  quickAddBody,
  REGISTER_STEPS,
  stepIssues,
  type RegisterDraft,
  type RegisterStep,
} from "@/lib/desk-register";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";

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
  const add = useQuickAddAthlete();
  const [step, setStep] = useState<RegisterStep>("child");
  const [draft, setDraft] = useState<RegisterDraft>(EMPTY_REGISTER_DRAFT);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof RegisterDraft>(k: K, v: RegisterDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  if (!allowed)
    return (
      <Empty
        icon={DoorOpen}
        title={t("mobile.desk.register.noAccessTitle")}
        description={t("mobile.desk.register.noAccessDescription")}
      />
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
      onSuccess: () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          variant: "success",
          label: t("mobile.desk.register.done"),
          description: t("mobile.desk.register.doneDesc", { name: draft.firstName.trim() }),
        });
        router.back();
      },
      onError: (e) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.desk.register.failed"),
          description: isApiError(e) ? e.message : undefined,
        });
      },
    });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-background"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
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
            <Row
              label={t("mobile.desk.register.guardianEmail")}
              value={draft.guardianEmail.trim()}
            />
            <Text className="font-body text-sm text-muted">
              {t("mobile.desk.register.noMedical")}
            </Text>
          </View>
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
            <Button
              className="flex-1"
              size="lg"
              isDisabled={add.isPending}
              accessibilityLabel={t("mobile.desk.register.submit")}
              testID="desk.register.submit"
              onPress={submit}
            >
              {add.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {t("mobile.desk.register.submit")}
              </Button.Label>
            </Button>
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
      </ScrollView>
    </KeyboardAvoidingView>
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
    <TextField isInvalid={!!error}>
      <Label>{label}</Label>
      <Input
        {...input}
        testID={testID}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        accessibilityLabel={label}
        className="font-body"
        style={{ minHeight: 48 }}
      />
      {error ? (
        <Text accessibilityRole="alert" className="font-body text-sm text-danger">
          {t("mobile.desk.register.fieldInvalid")}
        </Text>
      ) : hint ? (
        <Description>{hint}</Description>
      ) : null}
    </TextField>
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
