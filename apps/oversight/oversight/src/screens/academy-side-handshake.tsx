import type {
  HandshakeLookup,
  HandshakeRefusalReason,
  Representative,
} from "@academorix/oversight-api";
import {
  useConfirmHandshake,
  useIntentKey,
  useLookupHandshake,
  useRefuseHandshake,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { CodeField, type CodeState } from "@/components/code-field/code-field";
import { ChoiceCards } from "@/components/fields/fields";
import { RepresentativeFields } from "@/components/handshake/representative-fields";
import { VisitorCard } from "@/components/handshake/visitor-card";
import { PageHeader } from "@/components/kit-console/page-header";
import { Panel } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useWriteFail } from "@/components/settings/write-fail";
import { AcademyReceipts } from "@/screens/academy-side-receipt";
import { useFmt } from "@/functions/format.function";
import {
  enteredCode,
  lookupFailureOf,
  REFUSAL_REASONS,
  representativeOf,
  representativeProblemsOf,
  type RepresentativeProblem,
} from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";
import { isStepUpFailure, writeFailureOf } from "@/functions/write-failure.function";

/*
 * The academy's side of the handshake, as a sample page (in the real product it is the academy's own console, which
 * Oversight does not own). The academy's person on duty reads the six digits on the inspector's phone, sees who is
 * at the door (the inspector's name and APPROVED photo, the authority, the kind of visit) and confirms with who
 * stands for the academy, or says they are not confirming. It is a confirmation, never a key: either way the
 * visit goes on and the record says what happened. A code that is unknown, expired, used or another academy's gets
 * ONE answer.
 */

type Step =
  | { kind: "code" }
  | { kind: "found"; code: string; found: HandshakeLookup }
  | { kind: "confirmed"; found: HandshakeLookup; at: string; representative: Representative }
  | { kind: "refused"; found: HandshakeLookup };

function useSteps() {
  const [step, setStep] = useState<Step>({ kind: "code" });
  return { step, setStep, reset: () => setStep({ kind: "code" }) };
}

/** Step one: the six digits. */
function CodeStep({ onFound }: { onFound: (code: string, found: HandshakeLookup) => void }) {
  const { t } = useI18n();
  const look = useLookupHandshake();
  const intent = useIntentKey();
  const [cells, setCells] = useState("");
  const [state, setState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string | undefined>();
  const wait = useRetryAfter(look.error);
  const locked = wait.waiting;

  const submit = (typed: string) => {
    const code = enteredCode(typed);
    if (!code || look.isPending || locked) return;
    setMessage(undefined);
    look.mutate(
      { code },
      {
        intentKey: intent,
        onSuccess: (found) => {
          setState("success");
          onFound(code, found);
        },
        onError: (error) => {
          // A refused code is a new attempt next time; an answer that never arrived replays the same one.
          const why = lookupFailureOf(error);
          if (why !== "offline" && why !== "other") intent.renew();
          if (why === "not_found") {
            setState("wrong");
            setAttempt((a) => a + 1);
            setMessage(t("oversight.academySide.handshake.code.wrong"));
            setCells("");
          } else if (why === "not_available")
            setMessage(t("oversight.kit.error.not_available.title"));
          else if (why === "offline") setMessage(t("oversight.write.offline"));
          else if (why === "other") setMessage(t("oversight.settings.error.generic"));
        },
      },
    );
  };

  return (
    <Panel title={t("oversight.academySide.handshake.code.title")}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("oversight.academySide.handshake.code.why")}</p>
        <CodeField
          autoFocus
          attempt={attempt}
          description={t("oversight.academySide.handshake.code.hint")}
          errorMessage={message}
          format="000 000"
          label={t("oversight.academySide.handshake.code.label")}
          state={state}
          value={cells}
          onChange={(next) => {
            setCells(next);
            setState("idle");
          }}
          onComplete={submit}
        />
        <RateLimitNotice error={look.error} />
        <div className="flex justify-end">
          <Button
            isDisabled={enteredCode(cells) === null || locked}
            isPending={look.isPending}
            size="sm"
            variant="primary"
            onPress={() => submit(cells)}
          >
            {t("oversight.academySide.handshake.code.look")}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** The sheet that confirms: who stands for the academy. */
function ConfirmSheet({
  code,
  found,
  onClose,
  onDone,
  onStale,
}: {
  code: string;
  found: HandshakeLookup;
  onClose: () => void;
  onDone: (at: string, representative: Representative) => void;
  onStale: () => void;
}) {
  const { t, text } = useI18n();
  const confirm = useConfirmHandshake();
  const intent = useIntentKey();
  const fail = useWriteFail();
  const [role, setRole] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [problems, setProblems] = useState<readonly RepresentativeProblem[]>([]);

  const send = () => {
    const found2 = representativeProblemsOf({ role, name });
    setProblems(found2);
    const representative = representativeOf({ role, name });
    if (!representative || confirm.isPending) return;
    confirm.mutate(
      { code, representative },
      {
        intentKey: intent,
        onSuccess: (done) => onDone(done.confirmedAt, done.representative),
        onError: (error) => {
          const failure = writeFailureOf(error);
          if (lookupFailureOf(error) === "not_found") {
            // The code changed while the form was open: say so and start again from the digits.
            onStale();
            return;
          }
          if (failure?.kind === "person") setProblems(["person"]);
          else if (failure && !isStepUpFailure(failure)) fail(error, ["person"]);
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={name !== "" || role !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={confirm.isPending} size="sm" variant="primary" onPress={send}>
            {t("oversight.academySide.handshake.confirm.send")}
          </Button>
        </>
      }
      kicker={text(found.inspector.name)}
      title={t("oversight.academySide.handshake.confirm.title")}
      onClose={onClose}
    >
      <p className="text-sm text-muted">{t("oversight.academySide.handshake.confirm.why")}</p>
      <RepresentativeFields
        name={name}
        problems={problems}
        role={role}
        onName={(next) => {
          setName(next);
          setProblems([]);
        }}
        onRole={(next) => {
          setRole(next);
          setProblems([]);
        }}
      />
    </OverlaySheet>
  );
}

/** The sheet that says the academy is not confirming: a reason in words, neutral. */
function RefuseSheet({
  code,
  found,
  onClose,
  onDone,
  onStale,
}: {
  code: string;
  found: HandshakeLookup;
  onClose: () => void;
  onDone: () => void;
  onStale: () => void;
}) {
  const { t, text } = useI18n();
  const refuse = useRefuseHandshake();
  const intent = useIntentKey();
  const fail = useWriteFail();
  const [reason, setReason] = useState<HandshakeRefusalReason | null>(null);
  const [needed, setNeeded] = useState(false);

  const send = () => {
    if (!reason) return setNeeded(true);
    if (refuse.isPending) return;
    refuse.mutate(
      { code, reason },
      {
        intentKey: intent,
        onSuccess: onDone,
        onError: (error) => {
          if (lookupFailureOf(error) === "not_found") onStale();
          else fail(error);
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={reason !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={refuse.isPending} size="sm" variant="primary" onPress={send}>
            {t("oversight.academySide.handshake.refuse.send")}
          </Button>
        </>
      }
      kicker={text(found.inspector.name)}
      title={t("oversight.academySide.handshake.refuse.title")}
      onClose={onClose}
    >
      <p className="text-sm text-muted">{t("oversight.academySide.handshake.refuse.why")}</p>
      <ChoiceCards
        label={t("oversight.academySide.handshake.refuse.reasonLabel")}
        options={REFUSAL_REASONS.map((id) => ({
          id,
          label: t(`oversight.academySide.handshake.refuse.reason.${id}`),
        }))}
        value={reason}
        onChange={(next) => {
          setReason(next);
          setNeeded(false);
        }}
      />
      {needed ? (
        <p className="text-sm text-danger" role="alert">
          {t("oversight.academySide.handshake.refuse.needed")}
        </p>
      ) : null}
    </OverlaySheet>
  );
}

/** Step two: who is at the door, and the answer. */
function FoundStep({
  code,
  found,
  onConfirmed,
  onRefused,
  onStale,
  onBack,
}: {
  code: string;
  found: HandshakeLookup;
  onConfirmed: (at: string, representative: Representative) => void;
  onRefused: () => void;
  onStale: () => void;
  onBack: () => void;
}) {
  const { t, td } = useI18n();
  const [open, setOpen] = useState<"confirm" | "refuse" | null>(null);
  return (
    <div className="space-y-4">
      <VisitorCard authority={found.authority} inspector={found.inspector} kind={found.kind} />
      <Notice
        kind="info"
        role="note"
        title={td(`oversight.academySide.handshake.phase.${found.phase}`, "")}
      >
        {t("oversight.academySide.handshake.neverKey")}
      </Notice>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onPress={onBack}>
          {t("oversight.academySide.handshake.other")}
        </Button>
        <Button size="sm" variant="secondary" onPress={() => setOpen("refuse")}>
          {t("oversight.academySide.handshake.refuse.open")}
        </Button>
        <Button size="sm" variant="primary" onPress={() => setOpen("confirm")}>
          {t("oversight.academySide.handshake.confirm.open")}
        </Button>
      </div>
      {open === "confirm" ? (
        <ConfirmSheet
          code={code}
          found={found}
          onClose={() => setOpen(null)}
          onDone={(at, representative) => {
            setOpen(null);
            onConfirmed(at, representative);
          }}
          onStale={() => {
            setOpen(null);
            onStale();
          }}
        />
      ) : null}
      {open === "refuse" ? (
        <RefuseSheet
          code={code}
          found={found}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            onRefused();
          }}
          onStale={() => {
            setOpen(null);
            onStale();
          }}
        />
      ) : null}
    </div>
  );
}

export function AcademySideHandshakeScreen() {
  const { t, text, td } = useI18n();
  const { date, time } = useFmt();
  const { step, setStep, reset } = useSteps();
  const [stale, setStale] = useState(false);
  const again = () => {
    setStale(false);
    reset();
  };
  return (
    <div className="space-y-6">
      <PageHeader
        description={t("oversight.academySide.handshake.description")}
        title={t("oversight.academySide.nav.handshake")}
      />
      {stale ? (
        <Notice kind="info" role="status" title={t("oversight.academySide.handshake.stale")}>
          {t("oversight.academySide.handshake.staleWhy")}
        </Notice>
      ) : null}
      {step.kind === "code" ? (
        <CodeStep
          onFound={(code, found) => {
            setStale(false);
            setStep({ kind: "found", code, found });
          }}
        />
      ) : null}
      {step.kind === "found" ? (
        <FoundStep
          code={step.code}
          found={step.found}
          onBack={again}
          onConfirmed={(at, representative) =>
            setStep({ kind: "confirmed", found: step.found, at, representative })
          }
          onRefused={() => setStep({ kind: "refused", found: step.found })}
          onStale={() => {
            setStale(true);
            reset();
          }}
        />
      ) : null}
      {step.kind === "confirmed" ? (
        <div className="space-y-4">
          <Notice
            kind="success"
            role="status"
            title={td(`oversight.academySide.handshake.done.${step.found.phase}`, "", {
              name: text(step.found.inspector.name),
            })}
          >
            {t("oversight.academySide.handshake.done.who", {
              role: td(
                `oversight.presence.role.${step.representative.role}`,
                step.representative.role,
              ),
              name: step.representative.displayName,
              date: date(step.at),
              time: time(step.at),
            })}
          </Notice>
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onPress={again}>
              {t("oversight.academySide.handshake.another")}
            </Button>
          </div>
        </div>
      ) : null}
      {step.kind === "refused" ? (
        <div className="space-y-4">
          <Notice
            kind="info"
            role="status"
            title={t("oversight.academySide.handshake.refused.title", {
              name: text(step.found.inspector.name),
            })}
          >
            {t("oversight.academySide.handshake.refused.body")}
          </Notice>
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onPress={again}>
              {t("oversight.academySide.handshake.another")}
            </Button>
          </div>
        </div>
      ) : null}
      <AcademyReceipts />
    </div>
  );
}
