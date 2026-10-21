import { useTenantContext, useUpdateAttributes } from "@academorix/api/react";
import {
  activeAttributes,
  type AttributeDef,
  type AttributeValues,
  type Enrollment,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { NumberStepper } from "heroui-native-pro";
import { TriangleAlert, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { useToast } from "@/lib/toast";
import { AiAssessSuggest } from "@/components/ai/ai-assess-suggest";
import { FilterChip } from "@/components/coach/filter-chip";
import { nextRating } from "@/components/coach/rating-step";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Card } from "@/components/ui/section";
import { Eyebrow } from "@/components/ui/typography";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

type Value = number | string | boolean;
type Draft = Record<string, Value | undefined>;

/**
 * Coach assessment editor (C6). Inputs come from the sport's attribute set in the
 * registry — rating → stepper, number/duration → numeric field, select → chips,
 * boolean → yes/no. The server validates again and is the authority.
 *
 * Presented as a native page sheet; errors render inline because a toast would
 * sit underneath the modal.
 */
export function AssessSheet({
  open,
  onClose,
  enrollment,
  athleteName,
  teamName,
}: {
  open: boolean;
  onClose: () => void;
  enrollment: Pick<Enrollment, "id" | "athleteId" | "sportKey" | "attributes">;
  athleteName: string;
  teamName: string;
}) {
  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {open ? (
        <Editor
          onClose={onClose}
          enrollment={enrollment}
          athleteName={athleteName}
          teamName={teamName}
        />
      ) : null}
    </Modal>
  );
}

function Editor({
  onClose,
  enrollment,
  athleteName,
  teamName,
}: {
  onClose: () => void;
  enrollment: Pick<Enrollment, "id" | "athleteId" | "sportKey" | "attributes">;
  athleteName: string;
  teamName: string;
}) {
  const { t } = useI18n();
  const cfg = localizedSport(t, enrollment.sportKey);
  // The academy's active subset only (labels stay localized from `cfg`).
  const overlay = useTenantContext().data?.tenant.sports;
  const attributes = useMemo(() => {
    const on = new Set(activeAttributes(cfg.key, overlay).map((a) => a.key));
    return cfg.attributeSet.attributes.filter((a) => on.has(a.key));
  }, [cfg, overlay]);
  const update = useUpdateAttributes();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft>(() => ({ ...enrollment.attributes }));
  const [text, setText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      attributes
        .filter((a) => a.type === "number" || a.type === "duration")
        .map((a) => {
          const v = enrollment.attributes[a.key];
          return [a.key, typeof v === "number" ? String(v) : ""];
        }),
    ),
  );
  const [error, setError] = useState<string | null>(null);

  const groups = useMemo(() => {
    const m = new Map<string, AttributeDef[]>();
    for (const a of attributes) m.set(a.group, [...(m.get(a.group) ?? []), a]);
    return [...m.entries()];
  }, [attributes]);

  const changed: AttributeValues = useMemo(() => {
    const out: Record<string, Value> = {};
    for (const [k, v] of Object.entries(draft))
      if (v !== undefined && v !== enrollment.attributes[k]) out[k] = v;
    return out;
  }, [draft, enrollment.attributes]);
  const changeCount = Object.keys(changed).length;

  const set = (key: string, v: Value | undefined) => {
    setError(null);
    setDraft((d) => ({ ...d, [key]: v }));
  };

  const save = () => {
    if (!changeCount) return onClose();
    update.mutate(
      { enrollmentId: enrollment.id, values: changed },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          onClose();
          toast.show({
            variant: "success",
            label: t("mobile.coach.assess.saved"),
            description: `${athleteName} · ${teamName}`,
          });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setError(e instanceof Error ? e.message : t("mobile.coach.assess.saveFailed"));
        },
      },
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-background"
    >
      <View className="flex-row items-center justify-between border-b border-border px-4 pb-3 pt-4">
        <View className="flex-1">
          <Text
            accessibilityRole="header"
            className="font-heading-semibold text-lg text-foreground"
          >
            {t("mobile.coach.assess.title", { name: athleteName })}
          </Text>
          <Text className="font-body text-sm text-muted">
            {cfg.name} · {teamName}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mobile.coach.assess.closeLabel")}
          hitSlop={10}
          onPress={onClose}
          className="size-9 items-center justify-center rounded-full bg-surface-secondary"
        >
          <Icon as={X} size={18} />
        </Pressable>
      </View>

      <ScrollView
        {...verticalScrollProps()}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-6 px-4 pb-10 pt-4"
      >
        {/* Academorix AI: suggests values; each is applied only when the coach taps it. */}
        <AiAssessSuggest
          athleteId={enrollment.athleteId}
          enrollmentId={enrollment.id}
          onApply={(s) => {
            set(s.key, s.value);
            if (typeof s.value === "number")
              setText((prev) => (s.key in prev ? { ...prev, [s.key]: String(s.value) } : prev));
          }}
        />
        {groups.map(([group, defs]) => (
          <View key={group} className="gap-3">
            <Eyebrow className="px-1">{group}</Eyebrow>
            <Card className="gap-4">
              {defs.map((def) => (
                <Field
                  key={def.key}
                  def={def}
                  value={draft[def.key]}
                  text={text[def.key] ?? ""}
                  onText={(s) => {
                    setText((prev) => ({ ...prev, [def.key]: s }));
                    const n = Number(s.replace(",", "."));
                    set(def.key, s.trim() === "" || Number.isNaN(n) ? undefined : n);
                  }}
                  onChange={(v) => set(def.key, v)}
                />
              ))}
            </Card>
          </View>
        ))}

        {error ? (
          <View
            accessibilityRole="alert"
            className="flex-row items-center gap-2 rounded-md bg-danger-soft p-3"
          >
            <Icon as={TriangleAlert} size={18} color="danger" />
            <Text className="flex-1 font-body text-sm text-danger">{error}</Text>
          </View>
        ) : null}

        <Button onPress={save} isDisabled={update.isPending}>
          {update.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {changeCount
              ? t("mobile.coach.assess.saveChanges", { count: changeCount })
              : t("mobile.coach.assess.done")}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  def,
  value,
  text,
  onText,
  onChange,
}: {
  def: AttributeDef;
  value: Value | undefined;
  text: string;
  onText: (s: string) => void;
  onChange: (v: Value) => void;
}) {
  const { t } = useI18n();
  const label = (
    <Text className="font-body-semibold text-sm text-foreground">
      {def.label}
      {def.unit ? <Text className="font-body text-muted"> ({def.unit})</Text> : null}
    </Text>
  );

  switch (def.type) {
    case "rating":
      return (
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">{label}</View>
          <RatingStepper
            label={def.label}
            value={typeof value === "number" ? value : null}
            min={def.min ?? 1}
            max={def.max ?? 99}
            onChange={onChange}
          />
        </View>
      );
    case "number":
    case "duration":
      return (
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">
            {label}
            {def.type === "duration" ? (
              <Text className="font-body text-xs text-muted">
                {t(
                  def.lowerIsBetter
                    ? "mobile.coach.assess.secondsLower"
                    : "mobile.coach.assess.seconds",
                )}
              </Text>
            ) : null}
          </View>
          <TextInput
            accessibilityLabel={
              def.type === "duration"
                ? t("mobile.coach.assess.inSeconds", { label: def.label })
                : def.label
            }
            value={text}
            onChangeText={onText}
            keyboardType="decimal-pad"
            placeholder="—"
            className="w-28 rounded-lg border border-field-border bg-field-background px-3 py-2.5 text-right font-body-semibold text-base text-field-foreground"
            placeholderTextColorClassName="accent-muted"
          />
        </View>
      );
    case "select":
      return (
        <View className="gap-2">
          {label}
          <View className="flex-row flex-wrap gap-2">
            {(def.options ?? []).map((o) => (
              <FilterChip key={o} label={o} selected={value === o} onPress={() => onChange(o)} />
            ))}
          </View>
        </View>
      );
    case "boolean":
      return (
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">{label}</View>
          <View className="flex-row gap-2">
            <FilterChip
              label={t("mobile.coach.assess.yes")}
              selected={value === true}
              onPress={() => onChange(true)}
            />
            <FilterChip
              label={t("mobile.coach.assess.no")}
              selected={value === false}
              onPress={() => onChange(false)}
            />
          </View>
        </View>
      );
  }
}

function RatingStepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const set = (proposed: number) => {
    const next = nextRating(value, proposed, min, max);
    if (next !== null) {
      void Haptics.selectionAsync();
      onChange(next);
    }
  };
  // Unrated shows "—" but the stepper still needs a number; the first press lands on the midpoint.
  const shown = value ?? Math.round((min + max) / 2);
  const button = (delta: number) => ({
    accessibilityLabel: t(
      delta > 0 ? "mobile.coach.assess.increase" : "mobile.coach.assess.decrease",
      { label },
    ),
    accessibilityHint: t("mobile.coach.assess.longPressHint"),
    hitSlop: 6,
    // Holding repeats the step (built into NumberStepper), so no separate long-press jump.
    keepActiveAtBoundary: value === null,
  });
  return (
    <NumberStepper
      value={shown}
      onValueChange={set}
      minValue={min}
      maxValue={max}
      accessible={false}
      accessibilityLabel={
        value === null
          ? t("mobile.coach.assess.notRated", { label })
          : t("mobile.coach.assess.rated", { label, value })
      }
      animation={reduceMotion ? "disable-all" : undefined}
    >
      <NumberStepper.DecrementButton {...button(-1)} />
      <NumberStepper.Value
        accessibilityLiveRegion="polite"
        className={`w-10 text-center font-body-semibold text-xl ${value === null ? "text-muted" : "text-foreground"}`}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value === null ? "—" : undefined}
      </NumberStepper.Value>
      <NumberStepper.IncrementButton {...button(1)} />
    </NumberStepper>
  );
}
