import type {
  ChecklistAnswer,
  ChecklistSectionKey,
  FindingSeverity,
  VisitPackItem,
} from "@academorix/oversight-api";
import { useRouter } from "expo-router";
import {
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  Separator,
  TextArea,
  TextField,
  useThemeColor,
} from "heroui-native";
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Clock,
  CloudOff,
  type LucideIcon,
} from "lucide-react-native";
import { Fragment, useCallback } from "react";
import { Pressable, Text, View, type KeyboardTypeOptions } from "react-native";

import { ForwardChevron } from "@/components/icons";
import { useToneColor } from "@/components/status-chips";
import { useI18n, type AppKey } from "@/lib/i18n";
import type { ActionProblem, ChangeKind } from "@/lib/inspect/actions";
import type { EntryState, Receipt } from "@/lib/inspect/work";
import type { Tone } from "@/lib/map-view";
import type { OutboxSnapshot } from "@/lib/outbox/outbox";

/*
 * The pieces the visit's screens share (M2, ACA-1329): the words of a checklist (sections, answers,
 * severities, what blocks the close), where an action stands (sent, waiting on the phone, refused)
 * as a word, an icon and a tone together, the strip that says the phone is working without a signal,
 * and a list of choices that reads as radio buttons or check boxes to a screen reader.
 */

export const SECTION_WORD: Readonly<Record<Exclude<ChecklistSectionKey, "open_findings">, AppKey>> =
  {
    licensing: "oversight.mobile.work.section.licensing",
    people: "oversight.mobile.work.section.people",
    safeguarding: "oversight.mobile.work.section.safeguarding",
    health_safety: "oversight.mobile.work.section.healthSafety",
    facilities: "oversight.mobile.work.section.facilities",
  };

export const OUTCOME_WORD: Readonly<Record<ChecklistAnswer, AppKey>> = {
  met: "oversight.mobile.work.outcome.met",
  not_met: "oversight.mobile.work.outcome.notMet",
  not_seen: "oversight.mobile.work.outcome.notSeen",
  not_applicable: "oversight.mobile.work.outcome.notApplicable",
};

export const OUTCOME_TONE: Readonly<Record<ChecklistAnswer, Tone>> = {
  met: "success",
  not_met: "danger",
  not_seen: "warning",
  not_applicable: "default",
};

export const SEVERITY_WORD: Readonly<Record<FindingSeverity, AppKey>> = {
  minor: "oversight.mobile.work.severity.minor",
  major: "oversight.mobile.work.severity.major",
  critical: "oversight.mobile.work.severity.critical",
};

export const RECEIPT_WORD: Readonly<Record<Receipt, AppKey>> = {
  received: "oversight.mobile.work.receipt.received",
  declined: "oversight.mobile.work.receipt.declined",
  refused: "oversight.mobile.work.receipt.refused",
};

export const PROBLEM_WORD: Readonly<Record<ActionProblem, AppKey>> = {
  no_pack: "oversight.mobile.work.problem.noPack",
  not_started: "oversight.mobile.work.problem.notStarted",
  already_started: "oversight.mobile.work.problem.alreadyStarted",
  closed: "oversight.mobile.work.problem.closed",
  not_on_phone: "oversight.mobile.work.problem.notOnPhone",
  unknown_item: "oversight.mobile.work.problem.unknownItem",
  answer_invalid: "oversight.mobile.work.problem.answerInvalid",
  reason_needed: "oversight.mobile.work.problem.reasonNeeded",
  names_person: "oversight.mobile.work.problem.namesPerson",
  too_long: "oversight.mobile.work.problem.tooLong",
  empty: "oversight.mobile.work.problem.empty",
  below_pack: "oversight.mobile.work.problem.belowPack",
  not_met_only: "oversight.mobile.work.problem.notMetOnly",
  close_blocked: "oversight.mobile.work.problem.closeBlocked",
  receipt_needed: "oversight.mobile.work.problem.receiptNeeded",
  integrity_needed: "oversight.mobile.work.problem.integrityNeeded",
};

export const CHANGE_WORD: Readonly<Record<ChangeKind, AppKey>> = {
  start: "oversight.mobile.outbox.kind.start",
  answer: "oversight.mobile.outbox.kind.answer",
  finding: "oversight.mobile.outbox.kind.finding",
  note: "oversight.mobile.outbox.kind.note",
  close: "oversight.mobile.outbox.kind.close",
  other: "oversight.mobile.outbox.kind.other",
};

const STATE_MARK: Readonly<Record<EntryState, { tone: Tone; icon: LucideIcon; word: AppKey }>> = {
  sent: { tone: "success", icon: CheckCheck, word: "oversight.mobile.work.state.sent" },
  waiting: { tone: "warning", icon: Clock, word: "oversight.mobile.work.state.waiting" },
  failed: { tone: "danger", icon: AlertTriangle, word: "oversight.mobile.work.state.failed" },
};

const CHIP_COLOR: Record<Tone, "success" | "warning" | "danger" | "default" | "accent"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  default: "default",
  accent: "accent",
};

/** A word on a soft chip, with its icon: the tone is never the only signal. */
export function WordChip({
  tone,
  icon: Icon,
  label,
}: {
  tone: Tone;
  icon?: LucideIcon;
  label: string;
}) {
  const color = useToneColor(tone);
  return (
    <Chip color={CHIP_COLOR[tone]} size="sm" variant="soft">
      {Icon ? <Icon color={color} size={14} /> : null}
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

export function useStateWord() {
  const { t } = useI18n();
  return useCallback((state: EntryState) => t(STATE_MARK[state].word), [t]);
}

/** Where an action stands. A sent one says nothing unless `showSent`. */
export function EntryStateChip({
  state,
  showSent = false,
}: {
  state: EntryState;
  showSent?: boolean;
}) {
  const { t } = useI18n();
  if (state === "sent" && !showSent) return null;
  const mark = STATE_MARK[state];
  return <WordChip icon={mark.icon} label={t(mark.word)} tone={mark.tone} />;
}

export function OutcomeChip({ outcome }: { outcome: ChecklistAnswer | null }) {
  const { t } = useI18n();
  if (!outcome) return <WordChip label={t("oversight.mobile.work.answered")} tone="accent" />;
  return <WordChip label={t(OUTCOME_WORD[outcome])} tone={OUTCOME_TONE[outcome]} />;
}

/** An item's words: the pack's own in the reader's language, else the catalogue's sample wording. */
export function useItemLabel() {
  const { text, td } = useI18n();
  return useCallback(
    (item: Pick<VisitPackItem, "key" | "text" | "textKey">) =>
      item.text
        ? text(item.text)
        : td(`oversight.field.item.${item.textKey ?? item.key}`, item.key),
    [text, td],
  );
}

/**
 * Working without a signal, in one line: nothing is shown while everything is sent. The line opens
 * the outbox.
 */
export function OutboxStrip({ outbox }: { outbox: OutboxSnapshot }) {
  const { t } = useI18n();
  const router = useRouter();
  const muted = useThemeColor("muted");
  const danger = useToneColor("danger");
  const warning = useToneColor("warning");
  if (outbox.pending === 0 && !outbox.offline) return null;
  const words =
    outbox.failed > 0
      ? t("oversight.mobile.outbox.strip.failed", { count: outbox.failed })
      : outbox.paused
        ? t("oversight.mobile.outbox.strip.paused")
        : outbox.offline
          ? t("oversight.mobile.outbox.strip.offline", { count: outbox.pending })
          : t("oversight.mobile.outbox.strip.waiting", { count: outbox.pending });
  const Icon = outbox.failed > 0 ? AlertTriangle : outbox.offline ? CloudOff : Clock;
  return (
    <Pressable
      accessibilityHint={t("oversight.mobile.outbox.openHint")}
      accessibilityLabel={words}
      accessibilityRole="button"
      className="min-h-12 flex-row items-center gap-3 rounded-xl bg-surface px-4 py-3 active:bg-default"
      onPress={() => router.push("/outbox")}
    >
      <Icon color={outbox.failed > 0 ? danger : warning} size={20} />
      <Text className="flex-1 font-body text-sm text-foreground">{words}</Text>
      <ForwardChevron color={muted} />
    </Pressable>
  );
}

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

/**
 * Choices as rows on one surface: a radio group, or check boxes with `multiple`. The chosen rows
 * carry the lime check and say "selected" to a screen reader.
 */
export function ChoiceRows<T extends string>({
  label,
  options,
  selected,
  onToggle,
  multiple = false,
  disabled = false,
}: {
  label: string;
  options: readonly ChoiceOption<T>[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  multiple?: boolean;
  disabled?: boolean;
}) {
  const accent = useThemeColor("accent");
  return (
    <View accessibilityLabel={label} accessibilityRole={multiple ? undefined : "radiogroup"}>
      <View className="rounded-xl bg-surface">
        {options.map((option, i) => {
          const on = selected.includes(option.value);
          return (
            <Fragment key={option.value}>
              {i > 0 ? <Separator /> : null}
              <Pressable
                accessibilityLabel={
                  option.description ? `${option.label}, ${option.description}` : option.label
                }
                accessibilityRole={multiple ? "checkbox" : "radio"}
                accessibilityState={{ checked: on, disabled }}
                className="min-h-12 flex-row items-center gap-3 px-4 py-2 active:bg-default"
                disabled={disabled}
                onPress={() => onToggle(option.value)}
              >
                <View className="flex-1 gap-0.5">
                  <Text className="font-body-medium text-base text-foreground">{option.label}</Text>
                  {option.description ? (
                    <Text className="font-body text-xs text-muted">{option.description}</Text>
                  ) : null}
                </View>
                {on ? <Check color={accent} size={20} /> : <View className="size-5" />}
              </Pressable>
            </Fragment>
          );
        })}
      </View>
    </View>
  );
}

/** A sheet's own title (the sheets have no header bar). */
export function SheetTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View className="gap-1 pb-2">
      <Text accessibilityRole="header" className="font-heading-bold text-xl text-foreground">
        {title}
      </Text>
      {subtitle ? <Text className="font-body text-sm text-muted">{subtitle}</Text> : null}
    </View>
  );
}

/** One labelled field of a sheet: a line, or a box for a few sentences with `multiline`. */
export function WordsField({
  label,
  value,
  onChangeText,
  multiline = false,
  error,
  description,
  keyboardType,
  maxLength,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
  error?: string | null;
  description?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  placeholder?: string;
}) {
  const shared = {
    accessibilityLabel: label,
    value,
    onChangeText,
    ...(maxLength !== undefined ? { maxLength } : {}),
    ...(placeholder !== undefined ? { placeholder } : {}),
  };
  return (
    <TextField isInvalid={Boolean(error)}>
      <Label>{label}</Label>
      {multiline ? (
        <TextArea numberOfLines={4} {...shared} />
      ) : (
        <Input {...shared} {...(keyboardType ? { keyboardType } : {})} />
      )}
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}
