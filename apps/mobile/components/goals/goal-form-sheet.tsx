import type { GoalOptions } from "@academorix/api";
import { useCreateGoal, useGoalOptions } from "@academorix/api/react";
import { isolate } from "@academorix/i18n";
import {
  EMPTY_TARGET,
  GOAL_TITLE_MAX,
  type CommitmentKind,
  type GoalTarget,
  type GoalType,
  type Id,
} from "@academorix/domain";
import { I18nProvider } from "@academorix/i18n/native";
import { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import * as Haptics from "expo-haptics";
import { BottomSheet, Button, Input, Label, TextArea, TextField, useBottomSheetAwareHandlers } from "heroui-native";
import { NumberStepper, Segment, Stepper } from "heroui-native-pro";
import { Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { ListSkeleton } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

import { GoalDateField } from "./goal-date-field";
import { todayIso, TYPE_HINT_KEY, TYPE_ICON, TYPE_KEY } from "./labels";

type Toast = ReturnType<typeof useToast>["toast"];
type CreateGoal = ReturnType<typeof useCreateGoal>;

/**
 * "Propose a goal" (athlete, guardian of an under-12) / "New goal" (coach) — one stepped
 * HeroUI `BottomSheet`: type → target → details. What it offers comes from `useGoalOptions` (the
 * athlete's card skills, their test metrics, the commitments, the default due date) and
 * whether it proposes or creates is the server's `startsAs`.
 *
 * Junior privacy: when the options arrive with `numbersHidden`, the sheet offers only the
 * goal types that need no number of the athlete's (commitment, milestone) — a skill level or
 * a time to beat would put a figure in front of the family that the academy hides.
 *
 * HeroUI's portal host sits above the app's providers, so everything that reads app context
 * (query client, API, toast, i18n) is called here, outside the portal, and passed in; the
 * i18n context is re-provided inside the portal for `t()` in the children.
 */
export function GoalFormSheet({
  athleteId,
  open,
  onClose,
}: {
  athleteId: Id<"athlete">;
  open: boolean;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { toast } = useToast();
  const create = useCreateGoal();
  // Fetched only while the sheet is open, as before (the page sheet mounted its form on open).
  const q = useGoalOptions(open ? athleteId : null);
  // A fresh form every time the sheet opens; the old one stays mounted through the close animation.
  const [session, setSession] = useState(0);
  useEffect(() => {
    if (open) setSession((n) => n + 1);
  }, [open]);
  const title =
    q.data?.startsAs === "active" ? t("mobile.goals.create") : t("mobile.goals.propose");

  return (
    <BottomSheet isOpen={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <BottomSheet.Portal>
        <I18nProvider {...i18n.options} overrides={i18n.overrides} onLocaleChange={i18n.setLocale}>
          <BottomSheet.Overlay />
          <BottomSheet.Content
            snapPoints={["92%"]}
            enableDynamicSizing={false}
            enableOverDrag={false}
            keyboardBehavior="extend"
            keyboardBlurBehavior="restore"
            contentContainerClassName="h-full"
          >
            <View className="flex-1">
              <View className="flex-row items-center justify-between gap-3 border-b border-border pb-3">
                <BottomSheet.Title className="flex-1 font-heading-semibold text-xl">
                  {title}
                </BottomSheet.Title>
                <BottomSheet.Close
                  testID="goalForm.close"
                  accessibilityLabel={t("mobile.goals.form.close")}
                />
              </View>
              {q.data ? (
                <Steps
                  key={session}
                  options={q.data}
                  onClose={onClose}
                  create={create}
                  toast={toast}
                />
              ) : q.isError ? (
                <View className="gap-3 py-4">
                  <Text className="font-body text-sm text-danger">
                    {q.error instanceof Error ? q.error.message : t("mobile.goals.error")}
                  </Text>
                  <Button variant="secondary" onPress={() => void q.refetch()}>
                    <Button.Label className="font-body-semibold">
                      {t("mobile.goals.retry")}
                    </Button.Label>
                  </Button>
                </View>
              ) : (
                <ListSkeleton rows={3} />
              )}
            </View>
          </BottomSheet.Content>
        </I18nProvider>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}

interface Draft {
  type: GoalType | null;
  attribute: string | null;
  skillTarget: number;
  metricKey: string | null;
  metricTarget: string;
  commitment: CommitmentKind;
  attendance: number;
  checkins: number;
  title: string;
  description: string;
  dueDate: string;
}

const STEPS = 3;

function Steps({
  options,
  onClose,
  create,
  toast,
}: {
  options: GoalOptions;
  onClose: () => void;
  create: CreateGoal;
  toast: Toast;
}) {
  const { t } = useI18n();
  // Lifts the sheet over the keyboard for whichever field has focus.
  const keyboard = useBottomSheetAwareHandlers();
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  // Only what this athlete can have: no card skills (a timed sport) → no skill goal; no test
  // metrics for the group → no performance goal; hidden numbers → neither.
  const types = (["skill", "performance", "commitment", "milestone"] as const).filter(
    (type): boolean =>
      type === "skill"
        ? !options.numbersHidden && options.attributes.length > 0
        : type === "performance"
          ? !options.numbersHidden && options.metrics.length > 0
          : type === "commitment"
            ? options.commitments.length > 0
            : true,
  );
  const [d, setD] = useState<Draft>(() => ({
    type: null,
    attribute: options.attributes[0]?.key ?? null,
    skillTarget: nextLevel(options.attributes[0]),
    metricKey: options.metrics[0]?.key ?? null,
    metricTarget: "",
    commitment: options.commitments[0] ?? "attendance",
    attendance: 90,
    checkins: 3,
    title: "",
    description: "",
    dueDate: options.defaultDueDate,
  }));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const attribute = options.attributes.find((a) => a.key === d.attribute) ?? null;
  const metric = options.metrics.find((m) => m.key === d.metricKey) ?? null;
  const today = todayIso();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  const maxDue = todayIso(new Date(Date.now() + 400 * 86_400_000));

  const suggestedTitle = useMemo(() => {
    switch (d.type) {
      case "skill":
        return attribute ? t("mobile.goals.form.suggest.skill", { skill: attribute.label }) : "";
      case "performance":
        return metric ? t("mobile.goals.form.suggest.performance", { metric: metric.label }) : "";
      case "commitment":
        return d.commitment === "attendance"
          ? t("mobile.goals.form.suggest.attendance")
          : t("mobile.goals.form.suggest.checkins");
      default:
        return "";
    }
  }, [d.type, d.commitment, attribute, metric, t]);

  const metricNumber = Number(d.metricTarget.replace(",", "."));
  const targetReady =
    d.type === "skill"
      ? !!attribute
      : d.type === "performance"
        ? !!metric && d.metricTarget.trim() !== "" && Number.isFinite(metricNumber)
        : d.type !== null;
  const canNext =
    step === 0 ? d.type !== null && types.includes(d.type) : step === 1 ? targetReady : false;
  const finalTitle = (d.title.trim() || suggestedTitle).trim();

  const target = (): GoalTarget => {
    switch (d.type) {
      case "skill":
        return {
          ...EMPTY_TARGET,
          attribute: d.attribute,
          baseline: attribute?.current ?? null,
          target: d.skillTarget,
        };
      case "performance":
        return {
          ...EMPTY_TARGET,
          metricKey: d.metricKey,
          unit: metric?.unit ?? null,
          direction: metric?.direction ?? "higher",
          baseline: metric?.latest ?? null,
          target: metricNumber,
        };
      case "commitment":
        return {
          ...EMPTY_TARGET,
          commitment: d.commitment,
          target: d.commitment === "attendance" ? d.attendance : d.checkins,
        };
      default:
        return { ...EMPTY_TARGET };
    }
  };

  const submit = () => {
    if (!d.type) return;
    if (!finalTitle) return setProblem(t("mobile.goals.form.titleRequired"));
    setProblem(null);
    create.mutate(
      {
        athleteId: options.athleteId,
        teamId: options.teamId,
        type: d.type,
        title: finalTitle,
        description: d.description.trim() || null,
        target: target(),
        dueDate: d.dueDate,
      },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label:
              options.startsAs === "active"
                ? t("mobile.goals.form.created")
                : t("mobile.goals.form.proposed"),
          });
          onClose();
        },
        onError: (e) => setProblem(e instanceof Error ? e.message : String(e)),
      },
    );
  };

  const stepTitles = [
    t("mobile.goals.form.step.type"),
    t("mobile.goals.form.step.target"),
    t("mobile.goals.form.step.details"),
  ];

  return (
    <View className="flex-1">
      <View className="pt-4">
        <Stepper
          orientation="horizontal"
          currentStep={step}
          // Only back: a later step needs the earlier ones filled in.
          onStepChange={(s) => (s < step ? setStep(s) : undefined)}
        >
          {stepTitles.map((label) => (
            <Stepper.Step key={label} accessibilityLabel={label}>
              <Stepper.Rail />
              <Stepper.Content>
                <Stepper.Title className="font-body-semibold text-xs">{label}</Stepper.Title>
              </Stepper.Content>
            </Stepper.Step>
          ))}
        </Stepper>
      </View>

      <BottomSheetScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 16, paddingVertical: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {step === 0 ? (
          <View accessibilityRole="radiogroup" className="gap-2.5">
            {types.map((type) => (
              <Choice
                key={type}
                selected={d.type === type}
                onPress={() => set({ type })}
                title={t(TYPE_KEY[type])}
                hint={t(TYPE_HINT_KEY[type])}
                icon={<Icon as={TYPE_ICON[type]} size={22} />}
              />
            ))}
            {options.numbersHidden ? (
              <Text className="px-1 font-body text-xs text-muted">
                {t("mobile.goals.form.hiddenTypes")}
              </Text>
            ) : null}
          </View>
        ) : null}

        {step === 1 && d.type === "skill" ? (
          <View className="gap-4">
            <Eyebrow>{t("mobile.goals.form.skill")}</Eyebrow>
            <View accessibilityRole="radiogroup" className="gap-2">
              {options.attributes.map((a) => (
                <Choice
                  key={a.key}
                  selected={d.attribute === a.key}
                  onPress={() => set({ attribute: a.key, skillTarget: nextLevel(a) })}
                  title={a.label}
                  hint={
                    a.current === null
                      ? t("mobile.goals.form.notAssessed")
                      : t("mobile.goals.form.now", { value: a.current })
                  }
                  compact
                />
              ))}
            </View>
            {attribute ? (
              <NumberRow label={t("mobile.goals.form.level")}>
                <NumberStepper
                  value={d.skillTarget}
                  onValueChange={(v) => set({ skillTarget: v })}
                  minValue={Math.min((attribute.current ?? 0) + 1, attribute.max ?? 99)}
                  maxValue={attribute.max ?? 99}
                >
                  <NumberStepper.DecrementButton accessibilityLabel={t("mobile.goals.form.less")} />
                  <NumberStepper.Value className="font-body-semibold" />
                  <NumberStepper.IncrementButton accessibilityLabel={t("mobile.goals.form.more")} />
                </NumberStepper>
              </NumberRow>
            ) : null}
          </View>
        ) : null}

        {step === 1 && d.type === "performance" ? (
          <View className="gap-4">
            <Eyebrow>{t("mobile.goals.form.metric")}</Eyebrow>
            {options.metrics.length === 0 ? (
              <Text className="font-body text-sm text-muted">
                {t("mobile.goals.form.noMetrics")}
              </Text>
            ) : (
              <View accessibilityRole="radiogroup" className="gap-2">
                {options.metrics.map((m) => (
                  <Choice
                    key={m.key}
                    selected={d.metricKey === m.key}
                    onPress={() => set({ metricKey: m.key, metricTarget: "" })}
                    title={m.label}
                    hint={[
                      m.latest === null
                        ? t("mobile.goals.form.noResult")
                        : t("mobile.goals.form.latest", {
                            value: isolate(`${m.latest} ${m.unit}`),
                          }),
                      t(
                        m.direction === "lower"
                          ? "mobile.goals.form.lower"
                          : "mobile.goals.form.higher",
                      ),
                    ].join(" · ")}
                    compact
                  />
                ))}
              </View>
            )}
            {metric ? (
              <TextField isRequired>
                <Label className="font-body-semibold">
                  {t("mobile.goals.form.targetUnit", { unit: metric.unit })}
                </Label>
                <Input
                  value={d.metricTarget}
                  onChangeText={(v) => set({ metricTarget: v })}
                  keyboardType="decimal-pad"
                  onFocus={keyboard.onFocus}
                  onBlur={keyboard.onBlur}
                  placeholder={metric.latest === null ? "" : String(metric.latest)}
                  className="font-body"
                />
              </TextField>
            ) : null}
          </View>
        ) : null}

        {step === 1 && d.type === "commitment" ? (
          <View className="gap-4">
            <Segment
              value={d.commitment}
              onValueChange={(v: string) => set({ commitment: v as CommitmentKind })}
            >
              <Segment.Group>
                <Segment.Indicator />
                {options.commitments.map((c) => (
                  <Segment.Item key={c} value={c}>
                    <Segment.Label className="font-body-semibold">
                      {t(
                        c === "attendance"
                          ? "mobile.goals.form.attendance"
                          : "mobile.goals.form.checkins",
                      )}
                    </Segment.Label>
                  </Segment.Item>
                ))}
              </Segment.Group>
            </Segment>
            {d.commitment === "attendance" ? (
              <NumberRow label={t("mobile.goals.form.attendanceTarget")}>
                <NumberStepper
                  value={d.attendance}
                  onValueChange={(v) => set({ attendance: v })}
                  minValue={50}
                  maxValue={100}
                  step={5}
                >
                  <NumberStepper.DecrementButton accessibilityLabel={t("mobile.goals.form.less")} />
                  <NumberStepper.Value className="font-body-semibold" />
                  <NumberStepper.IncrementButton accessibilityLabel={t("mobile.goals.form.more")} />
                </NumberStepper>
              </NumberRow>
            ) : (
              <NumberRow label={t("mobile.goals.form.checkinsTarget")}>
                <NumberStepper
                  value={d.checkins}
                  onValueChange={(v) => set({ checkins: v })}
                  minValue={1}
                  maxValue={14}
                >
                  <NumberStepper.DecrementButton accessibilityLabel={t("mobile.goals.form.less")} />
                  <NumberStepper.Value className="font-body-semibold" />
                  <NumberStepper.IncrementButton accessibilityLabel={t("mobile.goals.form.more")} />
                </NumberStepper>
              </NumberRow>
            )}
          </View>
        ) : null}

        {step === 1 && d.type === "milestone" ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.goals.form.milestoneNote")}
          </Text>
        ) : null}

        {step === 2 ? (
          <View className="gap-4">
            <TextField isRequired>
              <Label className="font-body-semibold">{t("mobile.goals.form.title")}</Label>
              <Input
                value={d.title}
                onChangeText={(v) => set({ title: v })}
                onFocus={keyboard.onFocus}
                onBlur={keyboard.onBlur}
                placeholder={suggestedTitle || t("mobile.goals.form.titlePlaceholder")}
                maxLength={GOAL_TITLE_MAX}
                className="font-body"
              />
            </TextField>
            <TextField>
              <Label className="font-body-semibold">{t("mobile.goals.form.description")}</Label>
              <TextArea
                value={d.description}
                onChangeText={(v) => set({ description: v })}
                onFocus={keyboard.onFocus}
                onBlur={keyboard.onBlur}
                numberOfLines={3}
                maxLength={500}
                className="font-body"
              />
            </TextField>
            <GoalDateField
              label={t("mobile.goals.form.dueDate")}
              value={d.dueDate}
              onChange={(v) => set({ dueDate: v })}
              minimumDate={tomorrow > today ? tomorrow : today}
              maximumDate={maxDue}
            />
            <Text className="font-body text-xs text-muted">
              {options.startsAs === "active"
                ? t("mobile.goals.form.startsActive")
                : t("mobile.goals.form.startsProposed")}
            </Text>
          </View>
        ) : null}

        {problem ? (
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
            {problem}
          </Text>
        ) : null}
      </BottomSheetScrollView>

      <View className="flex-row gap-3 border-t border-border pb-8 pt-3">
        {step > 0 ? (
          <Button variant="secondary" onPress={() => setStep(step - 1)} className="flex-1">
            <Icon as={ChevronLeft} mirror size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.goals.form.back")}
            </Button.Label>
          </Button>
        ) : null}
        {step < STEPS - 1 ? (
          <Button isDisabled={!canNext} onPress={() => setStep(step + 1)} className="flex-1">
            <Button.Label className="font-body-semibold">
              {t("mobile.goals.form.next")}
            </Button.Label>
            <Icon as={ChevronRight} mirror size={16} color="accent-foreground" />
          </Button>
        ) : (
          <Button isDisabled={create.isPending} onPress={submit} className="flex-1">
            {create.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {options.startsAs === "active"
                ? t("mobile.goals.form.submitCreate")
                : t("mobile.goals.form.submitPropose")}
            </Button.Label>
          </Button>
        )}
      </View>
    </View>
  );
}

function nextLevel(a: { current: number | null; max: number | null } | undefined): number {
  if (!a) return 1;
  const next = (a.current ?? 0) + 1;
  return a.max === null ? next : Math.min(next, a.max);
}

function NumberRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-3 rounded-md border border-border bg-surface p-3">
      <Text className="flex-1 font-body-semibold text-sm text-foreground">{label}</Text>
      {children}
    </View>
  );
}

/** A selectable option card (radio semantics): icon, title, one-line hint, check when chosen. */
function Choice({
  selected,
  onPress,
  title,
  hint,
  icon,
  compact = false,
}: {
  selected: boolean;
  onPress: () => void;
  title: string;
  hint?: string;
  icon?: ReactNode;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={hint ? `${title}, ${hint}` : title}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`flex-row items-center gap-3 rounded-md border bg-surface ${compact ? "p-3" : "p-4"} ${
        selected ? "border-foreground" : "border-border"
      }`}
    >
      {icon ? (
        <View className="size-11 items-center justify-center rounded-md bg-surface-secondary">
          {icon}
        </View>
      ) : null}
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        {hint ? <Text className="font-body text-xs text-muted">{hint}</Text> : null}
      </View>
      {selected ? <Icon as={Check} size={18} strokeWidth={2.5} /> : null}
    </Pressable>
  );
}
