import type { GoalView } from "@academorix/api";
import {
  useCheckInGoal,
  useCheerGoal,
  useDecideGoal,
  useDropGoal,
  useExtendGoal,
} from "@academorix/api/react";
import { GOAL_CHEER_MAX, validateCheer, validateCheckIn } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, Label, TextArea, TextField } from "heroui-native";
import { NumberField } from "heroui-native-pro";
import { useState, type ReactNode } from "react";
import { ScrollView, Text } from "react-native";

import { useToast } from "@/lib/toast";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";

import type { GoalAction } from "./goal-actions";
import { GoalDateField } from "./goal-date-field";
import { todayIso } from "./labels";

/*
 * The goal actions — check in, cheer, decline / drop with a reason, extend — as the body of the
 * native formSheet route `/goals/action`. They used to be HeroUI `BottomSheet`s, but the goal
 * screen is pushed on the native stack and a portal renders beneath pushed screens (row 15.33,
 * same fix as `pay/[invoiceId]`). Each validates with the domain rule first, then lets the
 * server decide; a server refusal stays inline (a toast would sit under the sheet).
 */

/** Opens one goal action as a formSheet over the (pushed) goal screen. */
export const openGoalAction = (goalId: string, action: GoalAction) =>
  router.push({ pathname: "/goals/action", params: { goalId, action } });

/** Closes the sheet once the action is saved. */
type DoneProps = { onDone: () => void };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Frame({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 p-6 pb-8"
      className="bg-background"
    >
      <Text accessibilityRole="header" className="font-heading-semibold text-xl text-foreground">
        {title}
      </Text>
      {description ? <Text className="font-body text-sm text-muted">{description}</Text> : null}
      {children}
    </ScrollView>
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
export function CheckInForm({
  goal,
  onDone,
}: DoneProps & {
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
          onDone();
          toast.show({ variant: "success", label: t("mobile.goals.checkIn.saved") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };

  return (
    <Frame title={t("mobile.goals.checkIn.title")} description={goal.title}>
      {askValue ? (
        <NumberField
          value={value.trim() === "" ? Number.NaN : Number(value.replace(",", "."))}
          onChange={(n) => setValue(Number.isNaN(n) ? "" : String(n))}
          formatOptions={{ maximumFractionDigits: 3 }}
        >
          <Label className="font-body-semibold">
            {goal.target.unit
              ? t("mobile.goals.checkIn.valueUnit", { unit: goal.target.unit })
              : t("mobile.goals.checkIn.value")}
          </Label>
          <NumberField.Group>
            <NumberField.DecrementButton accessibilityLabel={t("mobile.goals.form.less")} />
            <NumberField.Input
              placeholder={t("mobile.goals.checkIn.valuePlaceholder")}
              className="font-body"
            />
            <NumberField.IncrementButton accessibilityLabel={t("mobile.goals.form.more")} />
          </NumberField.Group>
        </NumberField>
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
export function CheerForm({
  goal,
  onDone,
}: DoneProps & { goal: Pick<GoalView, "id" | "title" | "athleteName"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useCheerGoal();
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const first = goal.athleteName.split(" ")[0] ?? goal.athleteName;

  const submit = () => {
    const invalid = validateCheer(message);
    if (invalid) return setProblem(validationMessage(t, invalid));
    m.mutate(
      { goalId: goal.id, message: message.trim() },
      {
        onSuccess: () => {
          success();
          onDone();
          toast.show({ variant: "success", label: t("mobile.goals.cheer.sent", { name: first }) });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };

  return (
    <Frame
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
export function ReasonForm({
  goal,
  action,
  onDone,
}: DoneProps & { goal: Pick<GoalView, "id" | "title">; action: "decline" | "drop" }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const decide = useDecideGoal();
  const drop = useDropGoal();
  const pending = decide.isPending || drop.isPending;
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const done = (label: string) => ({
    onSuccess: () => {
      success();
      onDone();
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
export function ExtendForm({
  goal,
  onDone,
}: DoneProps & { goal: Pick<GoalView, "id" | "title" | "dueDate"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useExtendGoal();
  const today = todayIso();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  const start = goal.dueDate > today ? goal.dueDate : tomorrow;
  const [date, setDate] = useState(start);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () =>
    m.mutate(
      { goalId: goal.id, dueDate: date, reason: reason.trim() || null },
      {
        onSuccess: () => {
          success();
          onDone();
          toast.show({ variant: "success", label: t("mobile.goals.extend.done") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );

  return (
    <Frame title={t("mobile.goals.extend.title")} description={goal.title}>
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
