import type {
  ApprovalState,
  ApprovalStep,
  PendingAction,
  TextRef,
} from "@academorix/oversight-api";
import { useApproval, useSession } from "@academorix/oversight-api/react";
import { useRouter } from "expo-router";
import { Button, Separator, Surface, useThemeColor } from "heroui-native";
import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleX,
  ClipboardCheck,
  Clock,
  KeyRound,
  type LucideIcon,
} from "lucide-react-native";
import { Fragment, useCallback } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { EmptyState } from "@/src/components/empty-state/empty-state";
import { ForwardChevron } from "@/src/components/icons/icons";
import { Facts } from "@/src/components/records/records";
import { Loading, SectionLabel } from "@/src/components/screen/screen";
import { useToneColor } from "@/src/components/status-chips/status-chips";
import { WordChip } from "@/src/components/work/work";
import {
  daysLeft,
  expiresToday,
  roleKey,
  stepStatus,
  type StepStatus,
} from "@/src/functions/approvals.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { Tone } from "@/src/functions/map-view.function";

/*
 * An approval on the phone (M3, ACA-1331): its row in the inbox and its record, the same component
 * beside the list on a tablet and as the pushed screen on a phone. What the official may do is the
 * server's answer (`can.decide`); a decision is a step-up call, so the record says a code will be
 * asked. Nothing here names a child: an approval names an action, a case, a request or a pack.
 */

const STATE_MARK: Readonly<Record<ApprovalState, { tone: Tone; icon: LucideIcon }>> = {
  pending: { tone: "warning", icon: Clock },
  approved: { tone: "success", icon: CircleCheck },
  declined: { tone: "danger", icon: CircleX },
  withdrawn: { tone: "default", icon: Ban },
  expired: { tone: "default", icon: CircleDashed },
};

const STEP_MARK: Readonly<Record<StepStatus, { tone: Tone; icon: LucideIcon }>> = {
  approved: { tone: "success", icon: CircleCheck },
  declined: { tone: "danger", icon: CircleX },
  next: { tone: "warning", icon: Clock },
  later: { tone: "default", icon: CircleDashed },
  not_reached: { tone: "default", icon: Ban },
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The words of an approval: its sentence, its action, its state, who decides a step. */
export function useApprovalWords() {
  const { t, td, text, format } = useI18n();
  const sentence = useCallback(
    (ref: TextRef) => {
      const values: Record<string, string | number> = {};
      for (const [name, value] of Object.entries(ref.params ?? {}))
        values[name] = typeof value === "string" && DATE.test(value) ? format.date(value) : value;
      return td(`oversight.approvalText.${ref.key}`, ref.key, values);
    },
    [td, format],
  );
  return {
    summary: (a: Pick<PendingAction, "summary">) => sentence(a.summary),
    governs: (a: Pick<PendingAction, "action">) =>
      td(`oversight.approvals.governs.${a.action.governs}`, a.action.governs),
    state: (s: ApprovalState) => td(`oversight.approvals.state.${s}`, s),
    who: (step: Pick<ApprovalStep, "approver" | "approverRole">) =>
      step.approver ? text(step.approver.name) : td(roleKey(step.approverRole), step.approverRole),
    subject: (a: Pick<PendingAction, "subject">) =>
      "academy" in a.subject ? text(a.subject.academy.name) : null,
    left: (a: Pick<PendingAction, "state" | "expiresAt">, now: string) => {
      const days = daysLeft(a, now);
      return days === null ? null : t("oversight.approvals.left", { count: days });
    },
  };
}

/** An approval's state as an icon and a word, never colour alone. */
export function ApprovalStateChip({ state }: { state: ApprovalState }) {
  const words = useApprovalWords();
  const mark = STATE_MARK[state];
  return <WordChip icon={mark.icon} label={words.state(state)} tone={mark.tone} />;
}

/** A row of the inbox: what is asked, about which academy, by whom, and how long it still waits. */
export function ApprovalRow({
  approval,
  now,
  today,
  selected,
  onPress,
}: {
  approval: PendingAction;
  now: string;
  today: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { t, text } = useI18n();
  const words = useApprovalWords();
  const muted = useThemeColor("muted");
  const summary = words.summary(approval);
  const subject = words.subject(approval);
  const left = words.left(approval, now);
  const soon = expiresToday(approval, today);
  const by = t("oversight.mobile.approvals.askedBy", { name: text(approval.requestedBy.name) });
  return (
    <Pressable
      accessibilityHint={t("oversight.mobile.approvals.openHint")}
      accessibilityLabel={[summary, subject, by, left].filter(Boolean).join(", ")}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`min-h-16 flex-row items-center gap-3 rounded-xl px-4 py-3 active:bg-default ${
        selected ? "bg-accent-soft" : "bg-surface"
      }`}
      onPress={onPress}
    >
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground" numberOfLines={3}>
          {summary}
        </Text>
        <Text className="font-body text-sm text-muted" numberOfLines={2}>
          {[subject, by].filter(Boolean).join(" · ")}
        </Text>
        {left ? (
          <View className="flex-row pt-1">
            <WordChip icon={Clock} label={left} tone={soon ? "danger" : "warning"} />
          </View>
        ) : null}
      </View>
      <ForwardChevron color={muted} />
    </Pressable>
  );
}

function StepRow({ approval, step }: { approval: PendingAction; step: ApprovalStep }) {
  const { t, td, text, format } = useI18n();
  const words = useApprovalWords();
  const status = stepStatus(approval, step);
  const mark = STEP_MARK[status];
  const color = useToneColor(mark.tone);
  const Icon = mark.icon;
  const decided =
    (status === "approved" || status === "declined") && step.decidedBy && step.decidedAt
      ? t(
          status === "approved"
            ? "oversight.approvals.stepStatus.approved"
            : "oversight.approvals.stepStatus.declined",
          { name: text(step.decidedBy.name), date: format.date(step.decidedAt) },
        )
      : td(`oversight.approvals.stepStatus.${status}`, status);
  return (
    <View accessible className="min-h-14 flex-row items-start gap-3 px-4 py-3">
      <Icon color={color} size={20} />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">
          {`${t("oversight.approvals.step.label", { step: step.index + 1 })} · ${words.who(step)}`}
        </Text>
        <Text className="font-body text-sm text-muted">{decided}</Text>
        {step.reason ? (
          <Text className="font-body text-sm text-foreground">{`${t("oversight.approvals.step.reason")}: ${step.reason}`}</Text>
        ) : null}
      </View>
    </View>
  );
}

/** The record of one approval (`useApproval`), with the decision's two buttons when it is the caller's. */
export function ApprovalRecord({ approvalId }: { approvalId: string }) {
  const { t, text, format } = useI18n();
  const router = useRouter();
  const session = useSession().data;
  const query = useApproval(approvalId);
  const words = useApprovalWords();
  const accent = useThemeColor("accent-soft-foreground");
  const a = query.data;
  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  if (!a)
    return (
      <EmptyState
        action={{ label: t("oversight.mobile.tryAgain"), onPress: () => void query.refetch() }}
        body={t("oversight.mobile.approvals.goneBody")}
        icon={ClipboardCheck}
        title={t("oversight.mobile.approvals.goneTitle")}
      />
    );
  // The server's clock: before the session is known, no days are counted.
  const now = session?.now ?? "";
  const left = words.left(a, now);
  const subject = words.subject(a);
  const decide = (decision: "approve" | "decline") =>
    router.push({ pathname: "/approval/decide", params: { id: a.approvalId, decision } });
  const canDecide = a.can.decide && a.state === "pending";
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-4"
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={
        <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
      }
    >
      <View className="gap-2">
        <Text accessibilityRole="header" className="font-heading-bold text-2xl text-foreground">
          {words.summary(a)}
        </Text>
        <View className="flex-row flex-wrap gap-2">
          <ApprovalStateChip state={a.state} />
          {left ? <WordChip icon={Clock} label={left} tone="warning" /> : null}
        </View>
      </View>
      <Facts
        rows={[
          { label: t("oversight.mobile.approvals.action"), value: words.governs(a) },
          ...(subject ? [{ label: t("oversight.mobile.approvals.academy"), value: subject }] : []),
          {
            label: t("oversight.mobile.approvals.asked"),
            value: t("oversight.mobile.approvals.askedOn", {
              name: text(a.requestedBy.name),
              date: format.date(a.requestedAt),
            }),
          },
          {
            label: t("oversight.mobile.approvals.runsOut"),
            value: format.date(a.expiresAt),
          },
        ]}
      />
      {a.requesterNote ? (
        <View className="gap-2">
          <SectionLabel>
            {t(
              a.action.kind === "issue_case_step"
                ? "oversight.approvals.note.academy"
                : "oversight.approvals.note.other",
            )}
          </SectionLabel>
          <Surface variant="default">
            <Text className="font-body text-base text-foreground">{a.requesterNote}</Text>
          </Surface>
        </View>
      ) : null}
      <SectionLabel>{t("oversight.approvals.steps.title")}</SectionLabel>
      <Surface className="gap-0 p-0" variant="default">
        {a.steps.map((step, i) => (
          <Fragment key={step.index}>
            {i > 0 ? <Separator /> : null}
            <StepRow approval={a} step={step} />
          </Fragment>
        ))}
      </Surface>
      {a.application ? (
        <Text className="font-body text-sm text-muted">
          {t(
            a.application.state === "applied"
              ? "oversight.approvals.decide.done.applied"
              : "oversight.approvals.decide.done.notApplied",
          )}
        </Text>
      ) : null}
      {canDecide ? (
        <View className="gap-3 pt-2">
          <View className="flex-row items-center gap-2">
            <KeyRound color={accent} size={16} />
            <Text className="flex-1 font-body text-xs text-muted">
              {t("oversight.mobile.approvals.stepUpNote")}
            </Text>
          </View>
          <Button size="lg" variant="primary" onPress={() => decide("approve")}>
            <Button.Label>{t("oversight.approvals.decide.approve")}</Button.Label>
          </Button>
          <Button size="lg" variant="danger-soft" onPress={() => decide("decline")}>
            <Button.Label>{t("oversight.approvals.decide.decline")}</Button.Label>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}
