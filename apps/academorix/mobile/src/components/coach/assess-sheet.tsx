import { useTenantContext, useUpdateAttributes } from "@academorix/api/react";
import {
  activeAttributes,
  type AttributeDef,
  type AttributeValues,
  type Enrollment,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { NumberStepper } from "heroui-native-pro";
import { TriangleAlert } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useReducedMotion } from "@/src/components/motion/motion";

import { useToast } from "@/src/functions/toast.function";
import { AiAssessSuggest } from "@/src/components/ai/ai-assess-suggest";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { nextRating } from "@/src/components/coach/rating-step";
import { AssessHead } from "@/src/components/development/assess-head";
import { SuggestionQueue } from "@/src/components/development/suggestion-queue";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormField } from "@/src/components/ui/form-field";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { Section } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";

type Value = number | string | boolean;
type Draft = Record<string, Value | undefined>;

/**
 * Coach assessment editor (C6). Inputs come from the sport's attribute set in the
 * registry — rating → stepper, number/duration → numeric field, select → searchable picker,
 * boolean → yes/no. The server validates again and is the authority.
 *
 * The body of the native formSheet route `/assess` (row 4.34 C: it was an RN `Modal`; a sheet
 * over the pushed athlete screen is a route, as for `pay/[invoiceId]` and `goals/action`).
 * Errors render inline because a toast would sit underneath the sheet.
 */
export function AssessEditor({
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
  const online = useIsOnline();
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

  // Which suggestions the coach has put into this assessment (a suggestion stays a suggestion:
  // nothing is saved until Save).
  const [applied, setApplied] = useState<ReadonlySet<string>>(new Set());
  const applyValue = (key: string, value: Value) => {
    set(key, value);
    if (typeof value === "number")
      setText((prev) => (key in prev ? { ...prev, [key]: String(value) } : prev));
    setApplied((prev) => new Set(prev).add(key));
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

  // The one accent action stays in view (the footer): Save writes only what changed.
  return (
    <FormScreen
      background
      contentClassName="gap-6 px-4 pb-6 pt-4"
      header={
        <AssessHead
          athleteId={enrollment.athleteId}
          athleteName={athleteName}
          sportKey={enrollment.sportKey}
          sportName={cfg.name}
          teamName={teamName}
          onClose={onClose}
        />
      }
      footer={
        <View className="gap-3 border-t border-border bg-background px-4 pb-8 pt-3">
          {error ? (
            <View
              accessibilityRole="alert"
              className="flex-row items-center gap-2 rounded-md bg-danger-soft p-3"
            >
              <Icon as={TriangleAlert} size={18} color="danger" />
              <Text className="flex-1 font-body text-sm text-danger">{error}</Text>
            </View>
          ) : null}
          {!online && changeCount > 0 ? (
            <Text
              testID="coach.assess.offline"
              accessibilityLiveRegion="polite"
              className="text-center font-body text-xs text-muted"
            >
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
          <Button
            testID="coach.assess.save"
            size="lg"
            onPress={save}
            isDisabled={update.isPending || (!online && changeCount > 0)}
            accessibilityLabel={
              changeCount
                ? t("mobile.coach.assess.saveChanges", { count: changeCount })
                : t("mobile.coach.assess.done")
            }
          >
            {update.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {changeCount
                ? t("mobile.coach.assess.saveChanges", { count: changeCount })
                : t("mobile.coach.assess.done")}
            </Button.Label>
          </Button>
          <Text className="text-center font-body text-xs text-muted">
            {t("mobile.coachDev.assess.saveNote")}
          </Text>
        </View>
      }
    >
      {/* Card suggestions waiting on this athlete: the coach decides each; nothing moves on its own. */}
      <SuggestionQueue
        athleteId={enrollment.athleteId}
        enrollment={enrollment}
        sportKey={enrollment.sportKey}
        appliedKeys={applied}
        onApply={applyValue}
      />
      {/* Academorix AI: suggests values; each is applied only when the coach taps it. */}
      <AiAssessSuggest
        athleteId={enrollment.athleteId}
        enrollmentId={enrollment.id}
        onApply={(s) => applyValue(s.key, s.value)}
      />
      {groups.map(([group, defs], gi) => (
        <Rise key={group} index={gi + 1}>
          <Section title={group}>
            <View className="overflow-hidden rounded-md border border-border bg-surface">
              {defs.map((def, i) => (
                <View
                  key={def.key}
                  className={`min-h-14 justify-center px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
                >
                  <Field
                    def={def}
                    value={draft[def.key]}
                    was={enrollment.attributes[def.key]}
                    text={text[def.key] ?? ""}
                    onText={(s) => {
                      setText((prev) => ({ ...prev, [def.key]: s }));
                      const n = Number(s.replace(",", "."));
                      set(def.key, s.trim() === "" || Number.isNaN(n) ? undefined : n);
                    }}
                    onChange={(v) => {
                      set(def.key, v);
                      // A hand edit means the rating no longer is the suggestion's value.
                      setApplied((prev) => {
                        if (!prev.has(def.key)) return prev;
                        const next = new Set(prev);
                        next.delete(def.key);
                        return next;
                      });
                    }}
                  />
                </View>
              ))}
            </View>
          </Section>
        </Rise>
      ))}
    </FormScreen>
  );
}

function Field({
  def,
  value,
  was,
  text,
  onText,
  onChange,
}: {
  def: AttributeDef;
  value: Value | undefined;
  /** The rating on the card now (rating attributes show "was" once it is changed). */
  was: Value | undefined;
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
          <View className="min-w-0 flex-1 gap-0.5">
            {label}
            {typeof value === "number" && typeof was === "number" && value !== was ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.coachDev.assess.was", { value: was })}
              </Text>
            ) : null}
          </View>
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
          <FormField
            hideLabel
            className="w-28"
            inputClassName="text-end font-body-semibold"
            label={
              def.type === "duration"
                ? t("mobile.coach.assess.inSeconds", { label: def.label })
                : def.label
            }
            value={text}
            onChangeText={onText}
            placeholder="—"
            inputProps={{ keyboardType: "decimal-pad" }}
          />
        </View>
      );
    case "select":
      return (
        // Academy-defined options: a searchable picker, not a wrap of chips (M4). Like the chips,
        // it picks a value but never clears one.
        <SearchableSelect
          clearable={false}
          label={def.unit ? `${def.label} (${def.unit})` : def.label}
          options={(def.options ?? []).map((o) => ({ value: o, label: o }))}
          value={typeof value === "string" ? value : null}
          onChange={(o) => {
            if (o) onChange(o);
          }}
        />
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
