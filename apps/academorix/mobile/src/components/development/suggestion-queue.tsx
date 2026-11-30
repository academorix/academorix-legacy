import type { PbSuggestionView, SuggestionView } from "@academorix/api";
import {
  useAttributeSuggestions,
  useDecidePbSuggestion,
  useDecideSuggestion,
  usePbSuggestions,
  useTeam,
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

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";

import { ReadNotice } from "./read-notice";
import { SuggestionRow } from "./suggestion-row";
import { readFailure } from "./state-model";
import { suggestionsForEnrollment } from "./suggestion-model";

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
 *   Until then it stays listed as approved (with Apply, like a tracker one), so closing the
 *   assessment without saving never loses it. It is offered only while the card's current value
 *   for that attribute still equals the suggestion's `from`: once the card moved (the saved
 *   assessment applied it, or anything else changed it) it is stale and is not listed.
 * - Rejecting needs a short reason: the server refuses a rejection without one.
 * Nothing reaches the card or the family until the coach approves. Errors stay inline: the
 * assessment is a native sheet, and a toast would sit underneath it.
 */

/** A suggestions read that did not finish (never "nothing waiting"): what to say and how to retry. */
type ReadFailed = { error: unknown; retry: () => void } | null;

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

const numberOrNull = (v: unknown): number | null => (typeof v === "number" ? v : null);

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
  children: (rows: readonly SuggestionView[], failed: ReadFailed) => ReactNode;
}) {
  return on ? (
    <TrackerQuery athleteId={athleteId}>{children}</TrackerQuery>
  ) : (
    <>{children(EMPTY_TRACKER, null)}</>
  );
}

function TrackerQuery({
  athleteId,
  children,
}: {
  athleteId: Id<"athlete">;
  children: (rows: readonly SuggestionView[], failed: ReadFailed) => ReactNode;
}) {
  const q = useAttributeSuggestions({ athleteId });
  const online = useIsOnline();
  return (
    <>
      {children(
        q.data ?? EMPTY_TRACKER,
        readFailure(q, online) ? { error: q.error, retry: () => void q.refetch() } : null,
      )}
    </>
  );
}

/**
 * Reads the pending and the approved test-result suggestions, only where performance is on. The
 * approved ones are not yet filtered: whether they are stale depends on the card (see
 * `currentApproved`).
 */
function TestFeed({
  on,
  athleteId,
  teamId,
  children,
}: {
  on: boolean;
  athleteId?: Id<"athlete"> | undefined;
  teamId?: string | undefined;
  children: (
    pending: readonly PbSuggestionView[],
    approved: readonly PbSuggestionView[],
    failed: ReadFailed,
  ) => ReactNode;
}) {
  const online = useIsOnline();
  const who = athleteId ? { athleteId } : {};
  const pendingStatus: SuggestionStatus = "pending";
  const approvedStatus: SuggestionStatus = "approved";
  const pendingQ = usePbSuggestions({ status: pendingStatus, ...who }, on);
  const approvedQ = usePbSuggestions({ status: approvedStatus, ...who }, on);
  const inTeam = (rows: readonly PbSuggestionView[]) =>
    teamId ? rows.filter((s) => s.team.id === teamId) : rows;
  const pending = on ? inTeam(pendingQ.data ?? EMPTY_TESTS) : EMPTY_TESTS;
  const approved = on ? inTeam(approvedQ.data ?? EMPTY_TESTS) : EMPTY_TESTS;
  const failedQ = on ? [pendingQ, approvedQ].find((q) => readFailure(q, online)) : undefined;
  return (
    <>
      {children(
        pending,
        approved,
        failedQ ? { error: failedQ.error, retry: () => void failedQ.refetch() } : null,
      )}
    </>
  );
}

/** The card's saved value of one attribute: a number, or null when it has none. undefined = unknown. */
type CardValue = (enrollmentId: string, attribute: string) => number | null | undefined;

/**
 * The approved test-result suggestions that may still be offered: the card's saved value of the
 * attribute still equals the suggestion's `from` (the same test the server makes when it applies
 * one), so a stale suggestion is not offered. Where the card is not known they are not listed.
 * Of several for one athlete and attribute only the latest decision is kept.
 */
function currentApproved(
  rows: readonly PbSuggestionView[],
  cardValue: CardValue,
): readonly PbSuggestionView[] {
  const latestFirst = [...rows]
    .filter((s) => s.status === "approved")
    .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
  const seen = new Set<string>();
  const out: PbSuggestionView[] = [];
  for (const s of latestFirst) {
    const key = `${s.enrollmentId}:${s.attribute}`;
    if (seen.has(key)) continue;
    const current = cardValue(s.enrollmentId, s.attribute);
    if (current === undefined || current !== s.from) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** Sends the coach's decisions and draws the rows; nothing at all when the queue is empty. */
function QueueBody({
  tracker,
  tests,
  approvedTests,
  cardValue,
  enrollment,
  sportKey,
  appliedKeys,
  onApply,
  showWho,
  bare,
  failed = null,
}: {
  tracker: readonly SuggestionView[];
  /** Pending test-result suggestions. */
  tests: readonly PbSuggestionView[];
  /** Approved test-result suggestions as the server has them (stale ones are dropped here). */
  approvedTests: readonly PbSuggestionView[];
  /** The card's saved value of an attribute, to tell a stale suggestion from a current one. */
  cardValue: CardValue;
  enrollment?: { id: string; attributes: AttributeValues } | undefined;
  sportKey: string;
  appliedKeys?: ReadonlySet<string> | undefined;
  onApply?: ((key: string, value: number) => void) | undefined;
  showWho: boolean;
  /** No heading frame: the caller already has one. */
  bare?: boolean;
  /** A read of the queue did not finish: said instead of leaving the queue looking empty. */
  failed?: ReadFailed;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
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
  // The open assessment takes ratings only from its own enrolment: another sport's are dropped.
  const testRows = suggestionsForEnrollment(tests, enrollment?.id);
  const approvedTestRows = currentApproved(
    suggestionsForEnrollment(approvedTests, enrollment?.id),
    cardValue,
  );
  if (
    !pending.length &&
    !approved.length &&
    !testRows.length &&
    !approvedTestRows.length &&
    failed === null
  )
    return null;

  const onFailed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setProblem(errorText(e));
  };
  const sendTracker = (s: SuggestionView, decision: "approve" | "reject", note?: string) => {
    setProblem(null);
    decideTracker.mutate(
      { suggestionId: s.id, decision, ...(note ? { note } : {}) },
      {
        onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
        onError: onFailed,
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
          // The coach's own approval: the open assessment takes the rating (still unsaved).
          if (decision === "approve") onApply?.(s.attribute, s.to);
        },
        onError: onFailed,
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
      {testRows.map((s) => (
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
      {approvedTestRows.map((s) => (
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
          state="approved"
          canDecide={false}
          busy={false}
          applied={appliedKeys?.has(s.attribute) ?? false}
          onApply={onApply ? () => onApply(s.attribute, s.to) : undefined}
          footnote={onApply ? undefined : t("mobile.coachDev.suggest.appliesNext")}
        />
      ))}
      {problem !== null ? <Problem text={problem} /> : null}
      {!online && (pending.length > 0 || testRows.length > 0) ? (
        <Text
          testID="suggestions.offline"
          accessibilityLiveRegion="polite"
          className="px-1 font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      {failed ? (
        <ReadNotice
          testID="suggestions.error"
          title={t("mobile.development.state.suggestionsFailed")}
          error={failed.error}
          onRetry={failed.retry}
        />
      ) : null}
    </>
  );
  if (bare) return <View className="gap-2.5">{rows}</View>;
  return <QueueFrame waiting={pending.length + testRows.length}>{rows}</QueueFrame>;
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
      {(tracker, trackerFailed) => (
        <TestFeed on={tests} athleteId={athleteId}>
          {(testRows, approvedRows, testFailed) => (
            <QueueBody
              failed={trackerFailed ?? testFailed}
              tracker={tracker}
              tests={testRows}
              approvedTests={approvedRows}
              cardValue={(enrollmentId, attribute) =>
                enrollmentId === enrollment.id
                  ? numberOrNull(enrollment.attributes[attribute])
                  : undefined
              }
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
 * Approve and Reject. An approved one stays listed, with a line that it is applied in the
 * athlete's next saved assessment (there is no assessment open here). Renders nothing when none
 * wait.
 */
export function TeamSuggestions({ teamId, sportKey }: { teamId: Id<"team">; sportKey: string }) {
  const on = useRouteOn("/development");
  if (!on) return null;
  return <TeamQueue teamId={teamId} sportKey={sportKey} />;
}

function TeamQueue({ teamId, sportKey }: { teamId: Id<"team">; sportKey: string }) {
  // The roster's saved card values (the screen already holds this read): they tell a current
  // approved suggestion from a stale one.
  const team = useTeam(teamId);
  const cards = new Map<string, AttributeValues>(
    (team.data?.roster ?? []).map((r) => [r.enrollment.id, r.enrollment.attributes]),
  );
  const cardValue: CardValue = (enrollmentId, attribute) => {
    const values = cards.get(enrollmentId);
    return values ? numberOrNull(values[attribute]) : undefined;
  };
  return (
    <TestFeed on teamId={teamId}>
      {(pending, approved, failed) => (
        <QueueBody
          failed={failed}
          tracker={EMPTY_TRACKER}
          tests={pending}
          approvedTests={approved}
          cardValue={cardValue}
          sportKey={sportKey}
          showWho
        />
      )}
    </TestFeed>
  );
}
