import type { PbSuggestionView, SuggestionView } from "@academorix/api";
import {
  useAttributeSuggestions,
  useDecidePbSuggestion,
  useDecideSuggestion,
  usePbSuggestions,
} from "@academorix/api/react";
import {
  approvedSuggestionValues,
  type AttributeValues,
  type Id,
  type SuggestionStatus,
} from "@academorix/domain";
import { TriangleAlert } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Rise } from "@/components/ui/rise";
import { Section } from "@/components/ui/section";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";

import { SuggestionRow } from "./suggestion-row";

/*
 * Card suggestions (C-coach-dev, frame 16): tracker readings and test results that would move a
 * rating on an athlete's card. They are the server's queue (`useAttributeSuggestions`,
 * `usePbSuggestions`); the screen only shows them and sends the coach's decision.
 *
 * - A tracker suggestion (`wearables`) never writes the card. Approving it only marks it approved;
 *   it is added to an open assessment on the coach's tap and reaches the card when that
 *   assessment is saved.
 * - A test-result suggestion (`performance`): approving it only marks it approved (the server
 *   refuses it if the card changed meanwhile); the card changes when an assessment is saved.
 * - Rejecting needs a short reason: the server refuses a rejection without one.
 * Nothing reaches the card or the family until the coach approves. Errors stay inline: the
 * assessment is a native sheet, and a toast would sit underneath it.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : "");

/** Inline failure of a decision. */
function Problem({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="flex-row items-start gap-2 rounded-md bg-danger-soft p-3"
    >
      <Icon as={TriangleAlert} size={18} color="danger" />
      <Text className="flex-1 font-body text-sm text-danger">
        {text || t("mobile.coachDev.suggest.failed")}
      </Text>
    </View>
  );
}

/** The queue's heading: the title, how many wait, and the rule in one line. */
function QueueFrame({ waiting, children }: { waiting: number; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <Rise index={0}>
      <Section title={t("mobile.coachDev.suggest.title")} pictogram="report">
        <View className="flex-row flex-wrap items-center gap-2 px-1">
          {waiting > 0 ? (
            <Pill
              rowHeight
              label={t("mobile.coachDev.suggest.count", { count: waiting })}
              tone="accent"
            />
          ) : null}
          <Text className="min-w-0 flex-1 font-body text-xs text-muted">
            {t("mobile.coachDev.suggest.rule")}
          </Text>
        </View>
        <View className="gap-2.5">{children}</View>
      </Section>
    </Rise>
  );
}

type T = ReturnType<typeof useI18n>["t"];

const trackerSource = (s: SuggestionView, t: T) =>
  t("mobile.coachDev.suggest.source.tracker", {
    provider: s.provider === "footbar" ? "Footbar" : s.provider,
  });

const testSource = (s: PbSuggestionView, t: T) =>
  t(
    s.source === "gala"
      ? "mobile.coachDev.suggest.source.gala"
      : "mobile.coachDev.suggest.source.test",
    { test: s.testLabel },
  );

const EMPTY_TRACKER: readonly SuggestionView[] = [];
const EMPTY_TESTS: readonly PbSuggestionView[] = [];

/** Reads the tracker suggestions of one athlete, only where the wearables module is on. */
function TrackerFeed({
  on,
  athleteId,
  children,
}: {
  on: boolean;
  athleteId: Id<"athlete">;
  children: (rows: readonly SuggestionView[]) => ReactNode;
}) {
  return on ? (
    <TrackerQuery athleteId={athleteId}>{children}</TrackerQuery>
  ) : (
    <>{children(EMPTY_TRACKER)}</>
  );
}

function TrackerQuery({
  athleteId,
  children,
}: {
  athleteId: Id<"athlete">;
  children: (rows: readonly SuggestionView[]) => ReactNode;
}) {
  const q = useAttributeSuggestions({ athleteId });
  return <>{children(q.data ?? EMPTY_TRACKER)}</>;
}

/** Reads the pending test-result suggestions, only where performance is on. */
function TestFeed({
  on,
  athleteId,
  teamId,
  children,
}: {
  on: boolean;
  athleteId?: Id<"athlete"> | undefined;
  teamId?: string | undefined;
  children: (rows: readonly PbSuggestionView[]) => ReactNode;
}) {
  const status: SuggestionStatus = "pending";
  const q = usePbSuggestions({ status, ...(athleteId ? { athleteId } : {}) }, on);
  const rows = on ? (q.data ?? EMPTY_TESTS) : EMPTY_TESTS;
  return <>{children(teamId ? rows.filter((s) => s.team.id === teamId) : rows)}</>;
}

/** Sends the coach's decisions and draws the rows; nothing at all when the queue is empty. */
function QueueBody({
  tracker,
  tests,
  enrollment,
  sportKey,
  appliedKeys,
  onApply,
  showWho,
  bare,
}: {
  tracker: readonly SuggestionView[];
  tests: readonly PbSuggestionView[];
  enrollment?: { id: string; attributes: AttributeValues } | undefined;
  sportKey: string;
  appliedKeys?: ReadonlySet<string> | undefined;
  onApply?: ((key: string, value: number) => void) | undefined;
  showWho: boolean;
  /** No heading frame: the caller already has one. */
  bare?: boolean;
}) {
  const { t } = useI18n();
  const decideTracker = useDecideSuggestion();
  const decideTest = useDecidePbSuggestion();
  const [problem, setProblem] = useState<string | null>(null);

  const forEnrollment = enrollment
    ? tracker.filter((s) => s.enrollmentId === enrollment.id)
    : tracker;
  const pending = forEnrollment.filter((s) => s.status === "pending");
  const usable: AttributeValues = enrollment
    ? approvedSuggestionValues(forEnrollment, enrollment)
    : {};
  const approved = forEnrollment.filter(
    (s) => s.status === "approved" && usable[s.attribute] === s.to,
  );
  if (!pending.length && !approved.length && !tests.length) return null;

  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setProblem(errorText(e));
  };
  const sendTracker = (s: SuggestionView, decision: "approve" | "reject", note?: string) => {
    setProblem(null);
    decideTracker.mutate(
      { suggestionId: s.id, decision, ...(note ? { note } : {}) },
      {
        onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
        onError: failed,
      },
    );
  };
  const sendTest = (s: PbSuggestionView, decision: "approve" | "reject", note?: string) => {
    setProblem(null);
    decideTest.mutate(
      { suggestionId: s.id, decision, ...(note ? { note } : {}) },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          // The card moved: the open assessment takes the new rating rather than overwrite it.
          if (decision === "approve") onApply?.(s.attribute, s.to);
        },
        onError: failed,
      },
    );
  };
  const busyTracker = decideTracker.isPending ? decideTracker.variables?.suggestionId : undefined;
  const busyTest = decideTest.isPending ? decideTest.variables?.suggestionId : undefined;

  const rows = (
    <>
      {pending.map((s) => (
        <SuggestionRow
          key={s.id}
          id={s.id}
          sportKey={sportKey}
          attributeLabel={s.attributeLabel}
          from={s.from}
          to={s.to}
          basis={s.evidence.map((x) => x.basis).join(". ")}
          sourceLabel={trackerSource(s, t)}
          who={showWho ? `${s.athleteName} · ${s.teamName}` : undefined}
          athleteName={s.athleteName}
          state="pending"
          canDecide={s.canDecide}
          busy={busyTracker === s.id}
          onApprove={() => sendTracker(s, "approve")}
          onReject={(note) => sendTracker(s, "reject", note)}
        />
      ))}
      {tests.map((s) => (
        <SuggestionRow
          key={s.id}
          id={s.id}
          sportKey={sportKey}
          attributeLabel={s.attributeLabel}
          from={s.from}
          to={s.to}
          basis={s.basis}
          sourceLabel={testSource(s, t)}
          who={showWho ? `${s.athleteName} · ${s.team.name}` : undefined}
          athleteName={s.athleteName}
          state="pending"
          canDecide={s.canDecide}
          busy={busyTest === s.id}
          onApprove={() => sendTest(s, "approve")}
          onReject={(note) => sendTest(s, "reject", note)}
        />
      ))}
      {approved.map((s) => (
        <SuggestionRow
          key={s.id}
          id={s.id}
          sportKey={sportKey}
          attributeLabel={s.attributeLabel}
          from={s.from}
          to={s.to}
          basis={s.evidence.map((x) => x.basis).join(". ")}
          sourceLabel={trackerSource(s, t)}
          athleteName={s.athleteName}
          state="approved"
          canDecide={false}
          busy={false}
          applied={appliedKeys?.has(s.attribute) ?? false}
          onApply={onApply ? () => onApply(s.attribute, s.to) : undefined}
        />
      ))}
      {problem !== null ? <Problem text={problem} /> : null}
    </>
  );
  if (bare) return <View className="gap-2.5">{rows}</View>;
  return <QueueFrame waiting={pending.length + tests.length}>{rows}</QueueFrame>;
}

/**
 * The suggestions waiting on one athlete, inside the assessment sheet. Tracker suggestions are
 * only read where the wearables module is on; test-result suggestions where performance is.
 * Renders nothing when the queue is empty.
 */
export function SuggestionQueue({
  athleteId,
  enrollment,
  sportKey,
  appliedKeys,
  onApply,
}: {
  athleteId: Id<"athlete">;
  enrollment: { id: string; attributes: AttributeValues };
  sportKey: string;
  /** Attribute keys already put into the open assessment. */
  appliedKeys: ReadonlySet<string>;
  /** Put a rating into the open assessment (the coach's tap; nothing is saved by it). */
  onApply: (key: string, value: number) => void;
}) {
  const trackers = useRouteOn("/footbar");
  const tests = useRouteOn("/development");
  if (!trackers && !tests) return null;
  return (
    <TrackerFeed on={trackers} athleteId={athleteId}>
      {(tracker) => (
        <TestFeed on={tests} athleteId={athleteId}>
          {(testRows) => (
            <QueueBody
              tracker={tracker}
              tests={testRows}
              enrollment={enrollment}
              sportKey={sportKey}
              appliedKeys={appliedKeys}
              onApply={onApply}
              showWho={false}
            />
          )}
        </TestFeed>
      )}
    </TrackerFeed>
  );
}

/**
 * Test-result suggestions for one team (the test entry screen): who each is about, and the same
 * Approve and Reject. Renders nothing when none wait.
 */
export function TeamSuggestions({ teamId, sportKey }: { teamId: string; sportKey: string }) {
  const on = useRouteOn("/development");
  if (!on) return null;
  return (
    <TestFeed on teamId={teamId}>
      {(rows) => <QueueBody tracker={EMPTY_TRACKER} tests={rows} sportKey={sportKey} showWho />}
    </TestFeed>
  );
}
