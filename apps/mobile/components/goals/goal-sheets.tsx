import type { GoalView } from "@academorix/api";
import {
  useCheckInGoal,
  useCheerGoal,
  useDecideGoal,
  useDropGoal,
  useExtendGoal,
} from "@academorix/api/react";
import { GOAL_CHEER_MAX, validateCheer, validateCheckIn } from "@academorix/domain";
import { I18nProvider } from "@academorix/i18n/native";
import * as Haptics from "expo-haptics";
import { BottomSheet, Button, Input, Label, TextArea, TextField } from "heroui-native";
import { useEffect, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";

import { GoalDateField } from "./goal-date-field";
import { todayIso } from "./labels";

/*
 * The goal action sheets (HeroUI Native `BottomSheet`): check in, cheer, decline / drop with a
 * reason, extend. Each validates with the domain rule first, then lets the server decide; a
 * server refusal stays inline in the sheet (a toast would sit under it).
 */

type OpenProps = { isOpen: boolean; onOpenChange: (open: boolean) => void };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Frame({
  isOpen,
  onOpenChange,
  title,
  description,
  children,
}: OpenProps & { title: string; description?: string; children: ReactNode }) {
  // HeroUI's portal host sits above the app's providers, so the sheet's content would render
  // without the i18n context (a `useI18n()` inside it throws): carry it across the portal.
  const i18n = useI18n();
  return (
    <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange}>
      <BottomSheet.Portal>
        <I18nProvider {...i18n.options} overrides={i18n.overrides} onLocaleChange={i18n.setLocale}>
          <BottomSheet.Overlay />
          <BottomSheet.Content keyboardBehavior="interactive" keyboardBlurBehavior="restore">
            <View className="gap-4 pb-6">
              <View className="flex-row items-center justify-between gap-3">
                <BottomSheet.Title className="flex-1 font-heading-semibold text-xl">
                  {title}
                </BottomSheet.Title>
                <BottomSheet.Close />
              </View>
              {description ? (
                <BottomSheet.Description className="font-body text-sm text-muted">
                  {description}
                </BottomSheet.Description>
              ) : null}
              {children}
            </View>
          </BottomSheet.Content>
        </I18nProvider>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}

function Problem({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
      {text}
    </Text>
  );
}

function Submit({
  label,
  pending,
  disabled,
  onPress,
  variant = "primary",
}: {
  label: string;
  pending: boolean;
  disabled?: boolean;
  onPress: () => void;
  variant?: "primary" | "danger";
}) {
  return (
    <Button
      variant={variant}
      isDisabled={disabled || pending}
      onPress={onPress}
      accessibilityLabel={label}
    >
      {pending ? <ButtonSpinner /> : null}
      <Button.Label className="font-body-semibold">{label}</Button.Label>
    </Button>
  );
}

const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

/**
 * Check in on a goal: a value (performance goals, when numbers are shown), a note, the day.
 * A check-in commitment counts the check-in itself, so it asks for no value.
 */
export function CheckInSheet({
  goal,
  isOpen,
  onOpenChange,
}: OpenProps & {
  goal: Pick<GoalView, "id" | "type" | "title" | "numbersHidden" | "startedOn" | "target">;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useCheckInGoal();
  const today = todayIso();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [problem, setProblem] = useState<string | null>(null);
  const askValue = goal.type === "performance" && !goal.numbersHidden;
  useEffect(() => {
    if (!isOpen) {
      setValue("");
      setNote("");
      setDate(today);
      setProblem(null);
    }
  }, [isOpen, today]);

  const submit = () => {
    const parsed = askValue && value.trim() ? Number(value.replace(",", ".")) : null;
    if (parsed !== null && Number.isNaN(parsed))
      return setProblem(t("mobile.goals.checkIn.badValue"));
    const input = { value: parsed, note: note.trim() || null, date };
    if (input.value === null && !input.note) return setProblem(t("mobile.goals.checkIn.empty"));
    const invalid = validateCheckIn(input, {
      startedOn: goal.startedOn > today ? today : goal.startedOn,
      today,
    });
    if (invalid) return setProblem(validationMessage(t, invalid));
    setProblem(null);
    m.mutate(
      { goalId: goal.id, ...input },
      {
        onSuccess: () => {
          success();
          onOpenChange(false);
          toast.show({ variant: "success", label: t("mobile.goals.checkIn.saved") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };

  return (
    <Frame
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={t("mobile.goals.checkIn.title")}
      description={goal.title}
    >
      {askValue ? (
        <TextField>
          <Label className="font-body-semibold">
            {goal.target.unit
              ? t("mobile.goals.checkIn.valueUnit", { unit: goal.target.unit })
              : t("mobile.goals.checkIn.value")}
          </Label>
          <Input
            value={value}
            onChangeText={setValue}
            keyboardType="decimal-pad"
            placeholder={t("mobile.goals.checkIn.valuePlaceholder")}
            className="font-body"
          />
        </TextField>
      ) : null}
      <TextField>
        <Label className="font-body-semibold">{t("mobile.goals.checkIn.note")}</Label>
        <TextArea
          value={note}
          onChangeText={setNote}
          placeholder={t("mobile.goals.checkIn.notePlaceholder")}
          numberOfLines={3}
          maxLength={500}
          className="font-body"
        />
      </TextField>
      <GoalDateField
        label={t("mobile.goals.checkIn.date")}
        value={date}
        onChange={setDate}
        minimumDate={goal.startedOn < today ? goal.startedOn : today}
        maximumDate={today}
      />
      <Problem text={problem} />
      <Submit label={t("mobile.goals.checkIn.save")} pending={m.isPending} onPress={submit} />
    </Frame>
  );
}

/** Guardians only: one short encouragement (≤ 140 characters). No replies, no thread. */
export function CheerSheet({
  goal,
  isOpen,
  onOpenChange,
}: OpenProps & { goal: Pick<GoalView, "id" | "title" | "athleteName"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useCheerGoal();
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const first = goal.athleteName.split(" ")[0] ?? goal.athleteName;
  useEffect(() => {
    if (!isOpen) {
      setMessage("");
      setProblem(null);
    }
  }, [isOpen]);

  const submit = () => {
    const invalid = validateCheer(message);
    if (invalid) return setProblem(validationMessage(t, invalid));
    m.mutate(
      { goalId: goal.id, message: message.trim() },
      {
        onSuccess: () => {
          success();
          onOpenChange(false);
          toast.show({ variant: "success", label: t("mobile.goals.cheer.sent", { name: first }) });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };

  return (
    <Frame
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={t("mobile.goals.cheer.title", { name: first })}
      description={t("mobile.goals.cheer.hint", { name: first })}
    >
      <TextField>
        <Label className="font-body-semibold">{goal.title}</Label>
        <TextArea
          value={message}
          onChangeText={setMessage}
          placeholder={t("mobile.goals.cheer.placeholder")}
          numberOfLines={2}
          maxLength={GOAL_CHEER_MAX}
          autoFocus
          className="font-body"
        />
      </TextField>
      <Text className="self-end font-body text-xs text-muted">
        {t("mobile.goals.cheer.counter", { used: message.length, max: GOAL_CHEER_MAX })}
      </Text>
      <Problem text={problem} />
      <Submit
        label={t("mobile.goals.cheer.send")}
        pending={m.isPending}
        disabled={!message.trim()}
        onPress={submit}
      />
    </Frame>
  );
}

/** Decline a proposal, or drop a goal — both need a reason the athlete and family will see. */
export function ReasonSheet({
  goal,
  action,
  isOpen,
  onOpenChange,
}: OpenProps & { goal: Pick<GoalView, "id" | "title">; action: "decline" | "drop" }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const decide = useDecideGoal();
  const drop = useDropGoal();
  const pending = decide.isPending || drop.isPending;
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      setReason("");
      setProblem(null);
    }
  }, [isOpen]);

  const done = (label: string) => ({
    onSuccess: () => {
      success();
      onOpenChange(false);
      toast.show({ variant: "success", label });
    },
    onError: (e: unknown) => setProblem(errorText(e)),
  });
  const submit = () => {
    const r = reason.trim();
    if (!r) return setProblem(t("mobile.goals.reason.required"));
    if (action === "decline")
      decide.mutate(
        { goalId: goal.id, decision: "decline", reason: r },
        done(t("mobile.goals.decline.done")),
      );
    else drop.mutate({ goalId: goal.id, reason: r }, done(t("mobile.goals.drop.done")));
  };

  return (
    <Frame
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={t(action === "decline" ? "mobile.goals.decline.title" : "mobile.goals.drop.title")}
      description={goal.title}
    >
      <TextField isRequired>
        <Label className="font-body-semibold">{t("mobile.goals.reason.label")}</Label>
        <TextArea
          value={reason}
          onChangeText={setReason}
          placeholder={t("mobile.goals.reason.placeholder")}
          numberOfLines={3}
          maxLength={300}
          autoFocus
          className="font-body"
        />
      </TextField>
      <Problem text={problem} />
      <Submit
        variant="danger"
        label={t(
          action === "decline" ? "mobile.goals.decline.confirm" : "mobile.goals.drop.confirm",
        )}
        pending={pending}
        disabled={!reason.trim()}
        onPress={submit}
      />
    </Frame>
  );
}

/** Move the due date (an active or missed goal). */
export function ExtendSheet({
  goal,
  isOpen,
  onOpenChange,
}: OpenProps & { goal: Pick<GoalView, "id" | "title" | "dueDate"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useExtendGoal();
  const today = todayIso();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  const start = goal.dueDate > today ? goal.dueDate : tomorrow;
  const [date, setDate] = useState(start);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      setDate(start);
      setReason("");
      setProblem(null);
    }
  }, [isOpen, start]);

  const submit = () =>
    m.mutate(
      { goalId: goal.id, dueDate: date, reason: reason.trim() || null },
      {
        onSuccess: () => {
          success();
          onOpenChange(false);
          toast.show({ variant: "success", label: t("mobile.goals.extend.done") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );

  return (
    <Frame
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={t("mobile.goals.extend.title")}
      description={goal.title}
    >
      <GoalDateField
        label={t("mobile.goals.form.dueDate")}
        value={date}
        onChange={setDate}
        minimumDate={tomorrow}
      />
      <TextField>
        <Label className="font-body-semibold">{t("mobile.goals.extend.reason")}</Label>
        <TextArea
          value={reason}
          onChangeText={setReason}
          numberOfLines={2}
          maxLength={300}
          className="font-body"
        />
      </TextField>
      <Problem text={problem} />
      <Submit
        label={t("mobile.goals.extend.confirm")}
        pending={m.isPending}
        disabled={date <= today}
        onPress={submit}
      />
    </Frame>
  );
}
