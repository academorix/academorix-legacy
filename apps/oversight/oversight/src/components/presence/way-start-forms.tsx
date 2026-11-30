import type { VisitChecklist } from "@academorix/oversight-api";
import {
  useConfirmPlaceByCode,
  useIntentKey,
  useRequestSupervisorApproval,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { CodeField, type CodeState } from "@/components/code-field/code-field";
import { useStamper, useStartWithStamp } from "@/components/presence/use-presence";
import { WayDone, WayFrame, useWayFail } from "@/components/presence/way-parts";
import { CountedText } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { REASON_MAX, REASON_MIN, reasonProblemOf, sixDigits } from "@/functions/presence.function";
import { isStepUpFailure, writeFailureOf } from "@/functions/write-failure.function";

/*
 * The ways through the lock that END in a start: the licence code on the academy's own screen (weak signal or
 * indoors) and the supervisor's one-time code. Each takes a stamp of its own (`licence_code`, `supervisor_code`)
 * and starts only with a stamp that says the start is allowed; the code is a start code and nothing else.
 */

/** Weak signal or indoors: the six digits on the academy's rotating display. */
export function CodeForm({
  checklist,
  onDone,
  onBack,
}: {
  checklist: VisitChecklist;
  onDone: () => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const confirm = useConfirmPlaceByCode();
  const intent = useIntentKey();
  const stamper = useStamper(checklist.inspection.id);
  const starter = useStartWithStamp(checklist);
  const fail = useWayFail();
  const [cells, setCells] = useState("");
  const [state, setState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = (typed: string) => {
    const code = sixDigits(typed);
    if (!code || busy) return;
    setBusy(true);
    setMessage(undefined);
    void (async () => {
      try {
        await confirm.mutateAsync(
          { inspectionId: checklist.inspection.id, code },
          { intentKey: intent },
        );
        intent.renew();
        // The code is the place: the stamp says so, and the start names that stamp.
        const stamp = await stamper.stampNow({
          kind: "start",
          method: "licence_code",
        });
        const outcome = await starter.startWith(stamp);
        if (outcome.kind === "started") {
          setState("success");
          setDone(true);
        }
      } catch (error) {
        const failure = writeFailureOf(error);
        if (failure && !isStepUpFailure(failure)) {
          // A code that is not the one on the screen shakes the row and says so; every other refusal has its words.
          const wrong =
            typeof error === "object" &&
            error !== null &&
            (error as { reason?: unknown }).reason === "code_invalid";
          if (wrong) {
            setState("wrong");
            setAttempt((a) => a + 1);
            setMessage(t("oversight.presence.code.wrong"));
            setCells("");
          } else fail(error);
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  if (done)
    return (
      <WayDone title={t("oversight.presence.code.done")} onDone={onDone}>
        {t("oversight.presence.code.doneWhy")}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <>
          <Button isDisabled={busy} size="sm" variant="secondary" onPress={onBack}>
            {t("oversight.presence.way.back")}
          </Button>
          <Button
            isDisabled={sixDigits(cells) === null || stamper.deviceId === null}
            isPending={busy}
            size="sm"
            variant="primary"
            onPress={() => submit(cells)}
          >
            {t("oversight.presence.code.submit")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">{t("oversight.presence.code.why", { digits: n(6) })}</p>
      {stamper.deviceId === null ? (
        <Notice kind="info" role="note" title={t("oversight.presence.bind.needed")} />
      ) : null}
      <CodeField
        autoFocus
        attempt={attempt}
        description={t("oversight.presence.code.hint")}
        errorMessage={message}
        format="000 000"
        label={t("oversight.presence.code.label")}
        state={state}
        value={cells}
        onChange={(next) => {
          setCells(next);
          setState("idle");
        }}
        onComplete={submit}
      />
    </WayFrame>
  );
}

/** Anything else: ask the supervisor to approve the start, then enter the one-time code they give. */
export function ApprovalForm({
  checklist,
  onDone,
  onBack,
}: {
  checklist: VisitChecklist;
  onDone: () => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const ask = useRequestSupervisorApproval();
  const askKey = useIntentKey();
  const stamper = useStamper(checklist.inspection.id);
  const starter = useStartWithStamp(checklist);
  const fail = useWayFail();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ReturnType<typeof reasonProblemOf>>(null);
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);
  const [cells, setCells] = useState("");
  const [state, setState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);

  const send = () => {
    const found = reasonProblemOf(reason);
    setProblem(found);
    if (found || asking) return;
    setAsking(true);
    ask.mutate(
      { inspectionId: checklist.inspection.id, reason: reason.trim() },
      {
        intentKey: askKey,
        onSuccess: () => {
          askKey.renew();
          setAsked(true);
        },
        onError: (error) => {
          const failure = fail(error, ["person", "fields"]);
          if (failure?.kind === "person") setProblem("person");
          else if (failure?.kind === "fields") setProblem("short");
        },
        onSettled: () => setAsking(false),
      },
    );
  };

  const enter = (typed: string) => {
    const code = sixDigits(typed);
    if (!code || busy) return;
    setBusy(true);
    void (async () => {
      try {
        const stamp = await stamper.stampNow({
          kind: "start",
          method: "supervisor_code",
          supervisorCode: code,
        });
        const outcome = await starter.startWith(stamp);
        if (outcome.kind === "started") {
          setState("success");
          setStarted(true);
        }
      } catch (error) {
        const failure = writeFailureOf(error);
        if (failure && !isStepUpFailure(failure)) {
          const reasonWord =
            typeof error === "object" && error !== null
              ? (error as { reason?: unknown }).reason
              : undefined;
          if (reasonWord === "code_invalid") {
            setState("wrong");
            setAttempt((a) => a + 1);
            setCells("");
          } else fail(error);
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  if (started)
    return (
      <WayDone title={t("oversight.presence.approval.started")} onDone={onDone}>
        {t("oversight.presence.approval.startedWhy")}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <Button isDisabled={busy || asking} size="sm" variant="secondary" onPress={onBack}>
          {t("oversight.presence.way.back")}
        </Button>
      }
    >
      <section aria-labelledby="approval-ask" className="space-y-3">
        <h3 className="font-semibold" id="approval-ask">
          {t("oversight.presence.approval.askTitle")}
        </h3>
        <p className="text-sm text-muted">{t("oversight.presence.approval.askWhy")}</p>
        {asked ? (
          <Notice kind="success" role="status" title={t("oversight.presence.approval.asked")}>
            {t("oversight.presence.approval.askedWhy")}
          </Notice>
        ) : (
          <>
            <CountedText
              counter={t("oversight.presence.reason.counter", {
                count: n(reason.length),
                max: n(REASON_MAX),
              })}
              description={t("oversight.presence.reason.hint", { min: n(REASON_MIN) })}
              errorMessage={
                problem === "short"
                  ? t("oversight.presence.reason.short", { min: n(REASON_MIN) })
                  : problem === "long"
                    ? t("oversight.presence.reason.long", { max: n(REASON_MAX) })
                    : problem === "person"
                      ? t("oversight.person.refused")
                      : undefined
              }
              label={t("oversight.presence.approval.reason")}
              max={REASON_MAX}
              rows={3}
              value={reason}
              onChange={(value) => {
                setReason(value);
                setProblem(null);
              }}
            />
            <div className="flex justify-end">
              <Button isPending={asking} size="sm" variant="secondary" onPress={send}>
                {t("oversight.presence.approval.ask")}
              </Button>
            </div>
          </>
        )}
      </section>
      <section aria-labelledby="approval-code" className="space-y-3">
        <h3 className="font-semibold" id="approval-code">
          {t("oversight.presence.approval.codeTitle")}
        </h3>
        <p className="text-sm text-muted">{t("oversight.presence.approval.codeWhy")}</p>
        {stamper.deviceId === null ? (
          <Notice kind="info" role="note" title={t("oversight.presence.bind.needed")} />
        ) : null}
        <CodeField
          attempt={attempt}
          errorMessage={t("oversight.presence.approval.codeWrong")}
          format="000 000"
          label={t("oversight.presence.approval.codeLabel")}
          state={state}
          value={cells}
          onChange={(next) => {
            setCells(next);
            setState("idle");
          }}
          onComplete={enter}
        />
        <div className="flex justify-end">
          <Button
            isDisabled={sixDigits(cells) === null || stamper.deviceId === null}
            isPending={busy}
            size="sm"
            variant="primary"
            onPress={() => enter(cells)}
          >
            {t("oversight.presence.approval.start")}
          </Button>
        </div>
      </section>
    </WayFrame>
  );
}
