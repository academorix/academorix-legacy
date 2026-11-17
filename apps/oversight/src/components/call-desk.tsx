import type {
  CallDesk,
  CallOutcome,
  CallProviderStatus,
  CallSession,
} from "@academorix/oversight-api";
import {
  useAnswerCall,
  useEndCall,
  useIntentKey,
  useSetAgentAvailability,
} from "@academorix/oversight-api/react";
import { CircleCheck, CircleXmark, Clock, Handset, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import { Ltr, OfficialLine } from "@/components/case-kit";
import { Panel, ToneChip } from "@/components/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { SwitchRow } from "@/components/settings/switch-row";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  answerBlock,
  availabilityToggled,
  deskMode,
  isFinished,
  loggedTotal,
  mmss,
  secondsLeft,
  secondsRunning,
  type AnswerBlock,
} from "@/lib/call-desk";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";

/*
 * The call desk's parts (board CcCallCentre; the state machine is the server's, `lib/call-desk.ts` says what the
 * screen offers for each state): the telephony provider's health (a banner when degraded or down), the agent's
 * availability switch, the queue with the call ringing, the call in hand with its timer and "End call", the
 * wrap-up, and the agent's last calls. A call shows its masked number and times only: no name exists, and a
 * safety call is a time and a count. The desk is read again at the server's pace (`retryAfterSeconds`); between
 * two answers the timers run on this device's clock from the moment the answer arrived (`answeredAt`).
 */

/** A clock that ticks once a second while anything on the desk counts, so a timer moves between two answers. */
export function useSecondTick(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active]);
  return now;
}

const PROVIDER_TONE: Record<CallProviderStatus, "warning" | "danger"> = {
  up: "warning",
  degraded: "warning",
  down: "danger",
};

/** The provider's health: silent while it is up, a banner that says what it means for the agent otherwise. */
export function ProviderBanner({ provider }: { provider: CallDesk["provider"] }) {
  const { t } = useI18n();
  const { time } = useFmt();
  if (provider.status === "up") return null;
  return (
    <Notice
      kind={PROVIDER_TONE[provider.status]}
      role={provider.status === "down" ? "alert" : "status"}
      title={t(`oversight.calls.provider.${provider.status}.title`)}
    >
      {t(`oversight.calls.provider.${provider.status}.body`, { time: time(provider.checkedAt) })}
    </Notice>
  );
}

/** Who is on the desk, whether the desk takes calls, and the switch that changes it. */
export function AgentBar({ desk }: { desk: CallDesk }) {
  const { t } = useI18n();
  const set = useSetAgentAvailability();
  const fail = useWriteFail("oversight.calls.refused.");
  const { availability } = desk.agent;
  const next = availabilityToggled(availability);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-surface bg-surface p-4 shadow-surface">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <OfficialLine official={desk.agent.official} />
        <ToneChip
          icon={
            availability === "available" ? CircleCheck : availability === "busy" ? Handset : Clock
          }
          label={t(`oversight.calls.availability.${availability}`)}
          tone={
            availability === "available"
              ? "success"
              : availability === "busy"
                ? "accent"
                : "default"
          }
        />
      </div>
      <div className="w-full max-w-sm sm:w-auto sm:min-w-72">
        <SwitchRow
          hint={t(`oversight.calls.availability.${availability}.hint`)}
          isDisabled={next === null || set.isPending}
          isSelected={availability === "available" || availability === "busy"}
          label={t("oversight.calls.takeCalls")}
          onChange={() => {
            if (next === null) return;
            set.mutate({ availability: next }, { onError: (error) => void fail(error) });
          }}
        />
      </div>
    </div>
  );
}

function AnswerButton({
  call,
  primary,
  block,
}: {
  call: CallSession;
  primary: boolean;
  block: AnswerBlock | null;
}) {
  const { t } = useI18n();
  const answer = useAnswerCall();
  const fail = useWriteFail("oversight.calls.refused.");
  // One intent per ringing call: a second press while the answer is on its way answers it once.
  const intent = useIntentKey();
  return (
    <Button
      aria-label={t("oversight.calls.answer.named", { caller: call.callerMasked })}
      isDisabled={block !== null}
      isPending={answer.isPending}
      size="sm"
      variant={primary ? "primary" : "secondary"}
      onPress={() =>
        answer.mutate(
          { callId: call.callId },
          { intentKey: intent, onError: (error) => void fail(error) },
        )
      }
    >
      <Handset aria-hidden className="size-4" />
      {t("oversight.calls.answer")}
    </Button>
  );
}

/** The queue: calls ringing now, oldest first, each with the seconds before it is missed and Answer. */
export function CallQueue({
  desk,
  answeredAt,
  now,
}: {
  desk: CallDesk;
  answeredAt: number;
  now: number;
}) {
  const { t } = useI18n();
  const { time } = useFmt();
  const names = useNames();
  const block = answerBlock(desk);
  const columns: SummaryColumn<CallSession>[] = [
    {
      id: "caller",
      header: t("oversight.calls.col.caller"),
      cell: (c) => (
        <span className="block">
          <Ltr>{c.callerMasked}</Ltr>
          <span className="block text-xs font-normal text-muted">
            {t("oversight.calls.queue.line", {
              office: names.office(c.queue.officeId),
              time: time(c.startedAt),
            })}
          </span>
        </span>
      ),
    },
    {
      id: "ringing",
      header: t("oversight.calls.col.ringing"),
      align: "end",
      cell: (c) => (
        <span className="tabular-nums">
          {t("oversight.calls.ringLeft", {
            time: mmss(secondsLeft(c.ringSecondsLeft, answeredAt, now)),
          })}
        </span>
      ),
    },
    {
      id: "answer",
      header: t("oversight.calls.col.answer"),
      align: "end",
      cell: (c) => (
        <AnswerButton block={block} call={c} primary={c.callId === desk.queue[0]?.callId} />
      ),
    },
  ];
  return (
    <Panel
      aside={
        <ToneChip
          icon={Handset}
          label={t("oversight.calls.queue.count", { count: desk.queue.length })}
          tone="accent"
        />
      }
      title={t("oversight.calls.queue.title")}
    >
      <div aria-live="assertive" className="sr-only" role="status">
        {t("oversight.calls.queue.announce", { count: desk.queue.length })}
      </div>
      {block ? (
        <div className="mb-3">
          <Notice kind="warning" title={t(`oversight.calls.blocked.${block}`)} />
        </div>
      ) : null}
      <SummaryTable
        caption={t("oversight.calls.queue.title")}
        columns={columns}
        getRowId={(c) => c.callId}
        minWidth={520}
        rows={desk.queue}
      />
    </Panel>
  );
}

/** Nothing ringing and no call in hand. */
export function NoCall({ desk }: { desk: CallDesk }) {
  const { t } = useI18n();
  const down = desk.provider.status === "down";
  const away = desk.agent.availability !== "available";
  return (
    <EmptyState
      icon={
        down ? (
          <CircleXmark aria-hidden className="size-5" />
        ) : (
          <Handset aria-hidden className="size-5" />
        )
      }
      title={t(down ? "oversight.calls.noCall.down.title" : "oversight.calls.noCall.title")}
      why={t(
        down
          ? "oversight.calls.noCall.down.why"
          : away
            ? "oversight.calls.noCall.whyAway"
            : "oversight.calls.noCall.why",
      )}
    />
  );
}

const OUTCOMES: readonly CallOutcome[] = ["resolved", "passed_on", "no_action", "dropped"];

function EndCallSheet({ call, onClose }: { call: CallSession; onClose: () => void }) {
  const { t } = useI18n();
  const end = useEndCall();
  const fail = useWriteFail("oversight.calls.refused.");
  const intent = useIntentKey();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [missing, setMissing] = useState(false);
  return (
    <OverlaySheet
      dirty={outcome !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            form="oversight-end-call"
            isPending={end.isPending}
            size="sm"
            type="submit"
            variant="primary"
          >
            {t("oversight.calls.end.action")}
          </Button>
        </>
      }
      title={t("oversight.calls.end.title")}
      onClose={onClose}
    >
      <form
        noValidate
        className="space-y-4"
        id="oversight-end-call"
        onSubmit={(event) => {
          event.preventDefault();
          setMissing(false);
          end.mutate(
            // The server says what is wrong with an outcome; an empty one is sent as it is.
            { callId: call.callId, outcome: (outcome ?? "") as CallOutcome },
            {
              intentKey: intent,
              onSuccess: () => {
                notify.success(t("oversight.calls.end.done"));
                onClose();
              },
              onError: (error) => {
                const failure = fail(error, ["fields"]);
                if (failure?.kind === "fields") setMissing(true);
              },
            },
          );
        }}
      >
        <p className="text-sm text-muted">{t("oversight.calls.end.body")}</p>
        <Picker
          isRequired
          errorMessage={missing ? t("oversight.calls.end.outcomeError") : undefined}
          isInvalid={missing}
          label={t("oversight.calls.end.outcome")}
          options={OUTCOMES.map((o) => ({ id: o, label: t(`oversight.calls.outcome.${o}`) }))}
          value={outcome}
          onChange={(id) => {
            setOutcome(id as CallOutcome | null);
            setMissing(false);
          }}
        />
      </form>
    </OverlaySheet>
  );
}

/**
 * The call in hand: open (the timer runs, End call is offered) or wrapping (the agent writes it up; the logs
 * still link to it and the call closes by itself when the seconds run out).
 */
export function ActiveCall({
  session,
  answeredAt,
  now,
}: {
  session: CallSession;
  answeredAt: number;
  now: number;
}) {
  const { t } = useI18n();
  const { time } = useFmt();
  const [ending, setEnding] = useState(false);
  const open = session.state === "open";
  return (
    <Panel
      aside={
        <ToneChip
          icon={open ? Handset : Clock}
          label={
            open
              ? t("oversight.calls.onCall", {
                  time: mmss(secondsRunning(session.elapsedSeconds, answeredAt, now)),
                })
              : t("oversight.calls.wrapping", {
                  time: mmss(secondsLeft(session.wrapSecondsLeft, answeredAt, now)),
                })
          }
          tone={open ? "accent" : "warning"}
        />
      }
      title={t(open ? "oversight.calls.active.title" : "oversight.calls.wrap.title")}
    >
      <div className="space-y-3 text-sm">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-base font-semibold">
            <Ltr>{session.callerMasked}</Ltr>
          </span>
          <span className="text-muted">
            {t("oversight.calls.active.since", { time: time(session.startedAt) })}
          </span>
        </p>
        <p className="text-muted">
          {t("oversight.calls.active.logged", {
            complaints: session.logged.complaints,
            unlicensed: session.logged.unlicensed,
            safety: session.logged.safety,
          })}
        </p>
        <p className="text-xs text-muted">{t("oversight.calls.active.safetyNote")}</p>
        {open ? (
          <Button size="sm" variant="secondary" onPress={() => setEnding(true)}>
            {t("oversight.calls.end.action")}
          </Button>
        ) : (
          <Notice kind="info" title={t("oversight.calls.wrap.body")}>
            {session.outcome
              ? t("oversight.calls.wrap.outcome", {
                  outcome: t(`oversight.calls.outcome.${session.outcome}`),
                })
              : null}
          </Notice>
        )}
      </div>
      {ending ? <EndCallSheet call={session} onClose={() => setEnding(false)} /> : null}
    </Panel>
  );
}

/** The agent's last finished calls, newest first. */
export function RecentCalls({ desk }: { desk: CallDesk }) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  const columns: SummaryColumn<CallSession>[] = [
    {
      id: "when",
      header: t("oversight.calls.col.when"),
      cell: (c) =>
        t("oversight.reports.when", { date: date(c.startedAt), time: time(c.startedAt) }),
    },
    {
      id: "caller",
      header: t("oversight.calls.col.caller"),
      cell: (c) => <Ltr>{c.callerMasked}</Ltr>,
    },
    {
      id: "result",
      header: t("oversight.calls.col.result"),
      cell: (c) => (
        <ToneChip
          icon={c.state === "missed" ? TriangleExclamation : CircleCheck}
          label={
            c.state === "missed"
              ? t("oversight.calls.state.missed")
              : c.outcome
                ? t(`oversight.calls.outcome.${c.outcome}`)
                : t("oversight.calls.state.ended")
          }
          tone={c.state === "missed" ? "warning" : "default"}
        />
      ),
    },
    {
      id: "logged",
      header: t("oversight.calls.col.logged"),
      align: "end",
      cell: (c) => (isFinished(c.state) ? loggedTotal(c.logged) : "—"),
    },
  ];
  return (
    <Panel title={t("oversight.calls.recent.title")}>
      {desk.recent.length ? (
        <SummaryTable
          caption={t("oversight.calls.recent.title")}
          columns={columns}
          getRowId={(c) => c.callId}
          minWidth={520}
          rows={desk.recent}
        />
      ) : (
        <p className="text-sm text-muted">{t("oversight.calls.recent.empty")}</p>
      )}
    </Panel>
  );
}

/** What the desk shows for this agent now, by the state machine (`deskMode`). */
export function DeskState({
  desk,
  answeredAt,
  now,
}: {
  desk: CallDesk;
  answeredAt: number;
  now: number;
}) {
  const { t } = useI18n();
  const mode = deskMode(desk);
  if ((mode === "on_call" || mode === "wrapping") && desk.session)
    return (
      <div className="space-y-4">
        <ActiveCall answeredAt={answeredAt} now={now} session={desk.session} />
        {desk.queue.length > 0 ? (
          <Notice
            kind="info"
            role="status"
            title={t("oversight.calls.waiting", { count: desk.queue.length })}
          />
        ) : null}
      </div>
    );
  if (mode === "ringing") return <CallQueue answeredAt={answeredAt} desk={desk} now={now} />;
  return <NoCall desk={desk} />;
}
