import { isApiError } from "@academorix/oversight-api";
import {
  refreshOversight,
  useCompleteStepUp,
  useSession,
  useSignInContext,
} from "@academorix/oversight-api/react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@heroui/react";
import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { CodeField, type CodeState } from "@/components/code-field/code-field";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import {
  authRefusalOf,
  ssoProviderOf,
  ssoStepUpOutcomeOf,
  stepUpWhyOf,
  type StepUpWhy,
} from "@/functions/auth-errors.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * The step-up (spec 7.8.5): a second-factor code, asked for when the server refuses with
 * `step_up_required` (a named record, an approval, a sensitive export, a security setting) or with
 * `second_factor_required` (the authority asks for a factor and this session has none yet). The sheet
 * takes the code (`POST /identity/me/step-up { code }`, the shared `CodeField`), says how many tries are
 * left or when the lock ends, and after a right code asks the person to try the same thing again: the
 * refused call is never replayed behind their back. A passkey is a way in, never a step-up.
 *
 * `StepUpHost` listens to every failed read and write of the app: one place, so no screen has to.
 */

// The single sign-on confirmation (board AuthRealmStates F) loads when a named record asks for it.
const SsoStepUpSheet = lazy(async () => ({
  default: (await import("@/components/academies-switch/sso-step-up")).SsoStepUpSheet,
}));

const CODE_FORMAT = "000 000";
const CODE_LENGTH = 6;

/** The sheet's open state, outside React so any failed call can ask for it. */
let asked: StepUpWhy | null = null;
const listeners = new Set<() => void>();
const set = (value: StepUpWhy | null) => {
  asked = value;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Opens the step-up sheet (an inline "Confirm now" button does too). */
export const openStepUp = (why: StepUpWhy = "second_factor") => set(why);

/**
 * Told when a step-up was completed (the second factor was right): the inspector's lock lifts on it.
 * The listener lives as long as the caller keeps it; the returned function removes it.
 */
const doneListeners = new Set<() => void>();
export const onStepUpDone = (listener: () => void) => {
  doneListeners.add(listener);
  return () => void doneListeners.delete(listener);
};

type Outcome =
  | { kind: "wrong"; left: number }
  | { kind: "locked"; until: string }
  | { kind: "noFactor" }
  | { kind: "failed" };

function StepUpSheet({ why, onClose }: { why: StepUpWhy; onClose: () => void }) {
  const { t, format } = useI18n();
  const session = useSession().data;
  const step = useCompleteStepUp();
  const qc = useQueryClient();
  const [cells, setCells] = useState("");
  const [state, setState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The authority's name comes from the host's own context: the step-up can be asked before any session read worked.
  const context = useSignInContext(window.location.hostname).data;
  const authority =
    (context?.outcome === "found" ? context.realm.shortName : session?.authority.shortName) ?? "";

  const submit = (code: string) => {
    if (code.length !== CODE_LENGTH || step.isPending) return;
    setOutcome(null);
    step.mutate(
      { code },
      {
        onSuccess: (result) => {
          if (result.outcome === "elevated") {
            setState("success");
            const minutes = Math.max(
              1,
              Math.round((session?.auth.lifetimes.stepUpSeconds ?? 600) / 60),
            );
            notify.success(t("oversight.auth.stepUp.done", { minutes }));
            for (const listener of doneListeners) listener();
            // Everything the refusal left empty is asked again.
            void refreshOversight(qc, "all");
            window.setTimeout(onClose, 450);
            return;
          }
          setCells("");
          setState("wrong");
          setAttempt((n) => n + 1);
          setOutcome(
            result.outcome === "wrong_code"
              ? { kind: "wrong", left: result.attemptsLeft }
              : { kind: "locked", until: result.until },
          );
        },
        onError: (error) => {
          setCells("");
          setOutcome(
            isApiError(error) && error.reason === "no_second_factor"
              ? { kind: "noFactor" }
              : { kind: "failed" },
          );
        },
      },
    );
  };

  const message =
    outcome?.kind === "wrong"
      ? t("oversight.auth.stepUp.wrong", { left: format.number(outcome.left) })
      : outcome?.kind === "locked"
        ? t("oversight.auth.stepUp.locked", {
            time: format.time(outcome.until, {
              timeStyle: undefined,
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }),
          })
        : outcome?.kind === "failed"
          ? t("oversight.auth.stepUp.failed")
          : null;

  return (
    <OverlaySheet
      footer={
        <>
          <OverlayCancel>{t("oversight.auth.stepUp.cancel")}</OverlayCancel>
          <Button
            isDisabled={cells.length !== CODE_LENGTH || outcome?.kind === "locked"}
            isPending={step.isPending}
            size="sm"
            variant="primary"
            onPress={() => submit(cells)}
          >
            {t("oversight.auth.stepUp.confirm")}
          </Button>
        </>
      }
      kicker={authority}
      title={t("oversight.auth.stepUp.title")}
      width="narrow"
      onClose={onClose}
    >
      <div className="space-y-4" data-testid="step-up">
        <p className="text-muted">{t(`oversight.auth.stepUp.why.${why}`, { authority })}</p>
        {outcome?.kind === "noFactor" ? (
          <Notice kind="warning" role="alert" title={t("oversight.auth.stepUp.noFactor")} />
        ) : (
          <CodeField
            autoFocus
            attempt={attempt}
            errorMessage={message}
            format={CODE_FORMAT}
            label={t("oversight.auth.stepUp.label")}
            state={state}
            value={cells}
            onChange={(next) => {
              setCells(next);
              setState("idle");
            }}
            onComplete={submit}
          />
        )}
      </div>
    </OverlaySheet>
  );
}

/**
 * Mounted once, inside the providers: opens the sheet when any call is refused for a step-up or for
 * the authority's second factor, and the single sign-on confirmation when a record that names a
 * person is refused for it (board AuthRealmStates F). The refusal is read by its shape
 * (`lib/auth-errors.ts`).
 */
export function StepUpHost() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const why = useSyncExternalStore(
    subscribe,
    () => asked,
    () => null,
  );
  // The single sign-on confirmation's provider label; `""` = asked, with no label named.
  const [sso, setSso] = useState<string | null>(null);
  const closeSso = useCallback(() => setSso(null), []);
  // A page that went to the provider itself (a blocked tab) comes back with the outcome.
  useEffect(() => {
    const back = ssoStepUpOutcomeOf(window.location.hash);
    if (!back) return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    if (back.outcome === "confirmed") notify.success(t("oversight.auth.ssoStepUp.doneShort"));
    else notify.error(t("oversight.auth.ssoConfirmed.failedBody"));
  }, [t]);
  useEffect(() => {
    const check = (error: unknown) => {
      const kind = authRefusalOf(error);
      if (kind === "sso_reauth_required") setSso(ssoProviderOf(error) ?? "");
      if (kind === "step_up_required" || kind === "second_factor_required") set(stepUpWhyOf(error));
    };
    const offQueries = qc.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    const offWrites = qc.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    return () => {
      offQueries();
      offWrites();
    };
  }, [qc]);
  if (sso !== null)
    return (
      <Suspense fallback={null}>
        <SsoStepUpSheet provider={sso || null} onClose={closeSso} />
      </Suspense>
    );
  return why ? <StepUpSheet why={why} onClose={() => set(null)} /> : null;
}
