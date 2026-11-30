import type { Application } from "@academorix/oversight-api";
import {
  useDecideApplication,
  useIntentKey,
  useRequestMoreInformation,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Ltr } from "@/components/case-kit/case-kit";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useWriteFail } from "@/components/settings/write-fail";
import { StaleNotice } from "@/components/settings/stale-notice";
import { SuccessState } from "@/components/success-state/success-state";
import {
  decisionResult,
  decisionsFor,
  type Decision,
  type DecisionResult,
} from "@/functions/applications.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { knownFields } from "@/functions/write-failure.function";

/*
 * The two things an official does to an application: ask the academy for more information (the application is
 * sent back, and the server's clock brings the reply), and decide it, approve or decline, with a reason the
 * applicant reads word for word. Both carry the application's `revision`: when someone else changed it meanwhile
 * the answer is `aborted` (`stale_revision`), nothing is written and the sheet offers to reload (what was typed
 * stays). Approving needs a fresh second-factor proof: the step-up sheet opens by itself and the official presses
 * again after the code. Both texts are about an academy, never a person: the server refuses a text that holds one.
 */

const TEXT_MAX = 500;

export function RequestInformationSheet({
  application,
  onReload,
  reloading,
  onClose,
}: {
  application: Application;
  onReload: () => void;
  reloading: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const ask = useRequestMoreInformation();
  const wait = useRetryAfter(ask.error);
  const fail = useWriteFail("oversight.applications.refused.");
  const intent = useIntentKey();
  const [message, setMessage] = useState("");
  const [bad, setBad] = useState(false);
  const [person, setPerson] = useState(false);
  const [stale, setStale] = useState(false);
  const [sent, setSent] = useState(false);
  const FORM = "oversight-request-information";
  return (
    <OverlaySheet
      dirty={!sent && message !== ""}
      footer={
        sent ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
            <Button
              form={FORM}
              isDisabled={wait.waiting}
              isPending={ask.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.applications.ask.send")}
            </Button>
          </>
        )
      }
      kicker={<Ltr>{application.reference}</Ltr>}
      title={t("oversight.applications.ask.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={ask.error} />
      {sent ? (
        <SuccessState
          next={t("oversight.applications.ask.next")}
          title={t("oversight.applications.ask.done", { name: application.academyName })}
          onFinish={onClose}
        />
      ) : (
        <form
          noValidate
          className="space-y-4"
          id={FORM}
          onSubmit={(event) => {
            event.preventDefault();
            setBad(false);
            setPerson(false);
            setStale(false);
            ask.mutate(
              { applicationId: application.id, revision: application.revision, message },
              {
                intentKey: intent,
                onSuccess: () => {
                  notify.success(
                    t("oversight.applications.ask.done", { name: application.academyName }),
                  );
                  setSent(true);
                },
                onError: (error) => {
                  const failure = fail(error, ["stale", "fields", "person"]);
                  if (failure?.kind === "stale") setStale(true);
                  else if (failure?.kind === "person") setPerson(true);
                  else if (failure?.kind === "fields") {
                    setBad(knownFields(failure, ["message"]).length > 0);
                    if (!knownFields(failure, ["message"]).length)
                      notify.error(t("oversight.settings.error.invalid_argument"));
                  }
                },
              },
            );
          }}
        >
          {stale ? <StaleNotice isPending={reloading} onReload={onReload} /> : null}
          <p className="text-sm text-muted">{t("oversight.applications.ask.body")}</p>
          <CountedText
            counter={t("oversight.issue.counter", { count: n(message.length), max: n(TEXT_MAX) })}
            description={t("oversight.applications.textNote")}
            errorMessage={
              person
                ? t("oversight.person.refused")
                : bad
                  ? t("oversight.applications.textError")
                  : undefined
            }
            label={t("oversight.applications.ask.message")}
            max={TEXT_MAX}
            rows={5}
            value={message}
            onChange={(v) => {
              setMessage(v);
              setBad(false);
              setPerson(false);
            }}
          />
        </form>
      )}
    </OverlaySheet>
  );
}

export function DecideApplicationSheet({
  application,
  onReload,
  reloading,
  onClose,
}: {
  application: Application;
  onReload: () => void;
  reloading: boolean;
  onClose: () => void;
}) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const decide = useDecideApplication();
  const wait = useRetryAfter(decide.error);
  const fail = useWriteFail("oversight.applications.refused.");
  const intent = useIntentKey();
  const choices = decisionsFor(application);
  const [decision, setDecision] = useState<Decision | null>(
    choices.length === 1 ? choices[0]! : null,
  );
  const [reason, setReason] = useState("");
  const [marked, setMarked] = useState<readonly ("decision" | "reason")[]>([]);
  const [person, setPerson] = useState(false);
  const [stale, setStale] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [result, setResult] = useState<DecisionResult | null>(null);
  const FORM = "oversight-decide-application";
  return (
    <OverlaySheet
      dirty={result === null && (reason !== "" || decision !== null)}
      footer={
        result !== null ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
            <Button
              form={FORM}
              isDisabled={wait.waiting}
              isPending={decide.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.applications.decide.send")}
            </Button>
          </>
        )
      }
      kicker={<Ltr>{application.reference}</Ltr>}
      title={t("oversight.applications.decide.title", { name: application.academyName })}
      onClose={onClose}
    >
      <RateLimitNotice error={decide.error} />
      {result !== null ? (
        <SuccessState
          next={t(`oversight.applications.decide.next.${result}`)}
          title={t(`oversight.applications.decide.done.${result}`, {
            name: application.academyName,
          })}
          onFinish={onClose}
        />
      ) : (
        <form
          noValidate
          className="space-y-4"
          id={FORM}
          onSubmit={(event) => {
            event.preventDefault();
            setMarked([]);
            setPerson(false);
            setStale(false);
            setRefusal(null);
            decide.mutate(
              {
                applicationId: application.id,
                revision: application.revision,
                decision: (decision ?? "") as Decision,
                reason,
              },
              {
                intentKey: intent,
                onSuccess: (answer) => {
                  const done = decisionResult(decision ?? "decline", answer.status);
                  notify.success(
                    t(`oversight.applications.decide.done.${done}`, { name: answer.academyName }),
                  );
                  setResult(done);
                },
                onError: (error) => {
                  const failure = fail(error, ["stale", "fields", "person", "refused"]);
                  if (failure?.kind === "stale") setStale(true);
                  else if (failure?.kind === "person") setPerson(true);
                  else if (failure?.kind === "fields") {
                    const known = knownFields(failure, ["decision", "reason"] as const);
                    setMarked(known);
                    if (!known.length) notify.error(t("oversight.settings.error.invalid_argument"));
                  } else if (failure?.kind === "refused") setRefusal(failure.reason);
                },
              },
            );
          }}
        >
          {stale ? <StaleNotice isPending={reloading} onReload={onReload} /> : null}
          {refusal ? (
            <Notice
              kind="danger"
              role="alert"
              title={td(
                `oversight.applications.refused.${refusal}`,
                t("oversight.settings.error.failed_precondition"),
              )}
            />
          ) : null}
          <ChoiceCards
            columns={2}
            label={t("oversight.applications.decide.choose")}
            options={choices.map((c) => ({
              id: c,
              label: t(`oversight.applications.decide.${c}`),
              description: t(`oversight.applications.decide.${c}.hint`),
            }))}
            value={decision}
            onChange={(c) => {
              setDecision(c);
              setMarked((m) => m.filter((x) => x !== "decision"));
            }}
          />
          {marked.includes("decision") ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.applications.decide.error.decision")}
            </p>
          ) : null}
          {application.status === "needs_information" ? (
            <p className="text-xs text-muted">{t("oversight.applications.decide.waiting")}</p>
          ) : null}
          <CountedText
            counter={t("oversight.issue.counter", { count: n(reason.length), max: n(TEXT_MAX) })}
            description={t("oversight.applications.decide.reasonNote")}
            errorMessage={
              person
                ? t("oversight.person.refused")
                : marked.includes("reason")
                  ? t("oversight.applications.textError")
                  : undefined
            }
            label={t("oversight.applications.decide.reason")}
            max={TEXT_MAX}
            rows={5}
            value={reason}
            onChange={(v) => {
              setReason(v);
              setMarked((m) => m.filter((x) => x !== "reason"));
              setPerson(false);
            }}
          />
          <p className="text-xs text-muted">{t("oversight.applications.decide.stepUp")}</p>
        </form>
      )}
    </OverlaySheet>
  );
}
