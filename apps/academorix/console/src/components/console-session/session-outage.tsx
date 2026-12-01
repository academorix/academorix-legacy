import { STATUS_URL } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";
import { ExternalLink } from "@/components/platform/external-link";
import { Notice } from "@/components/platform/notice";
import { StatePage } from "@/components/platform/state-page";
import {
  sessionBootView,
  sessionBootWaiting,
  startSessionBootLimit,
  type SessionBootView,
  type SessionOutageReason,
} from "@/functions/boot/session-boot.function";

import { useConsoleSession } from "./console-session";

/*
 * The console's outage state (ACA-3022): what the session gates (`ConsoleGate`, `KioskGate`,
 * `OnboardingGate` in `app/root.tsx`) show in place of the loading screen when the session read fails
 * without an answer (a 5xx, no connection) or takes longer than SESSION_BOOT_LIMIT_MS. It is the shared
 * full-page state (ui.md "Full-page states always carry a brand illustration": `StatePage`, the
 * `error` drawing, the nearest one for an outage), plain words, Retry (asks the session again) and the
 * status page (`STATUS_URL`, the one already in `@academorix/domain`), with the reason in the feedback
 * family's danger callout under them. A 401 never comes here: the gates still send it to sign-in. The
 * edge's "Can't reach Academorix" banner above it (`ConfigGate`) is left as it is.
 */

/**
 * The gate's decision for the session: wait (the loading screen), the outage state, or go. Runs the
 * time limit of each wait; a Retry (`bootAttempt`) starts a new one.
 */
export function useSessionBoot(): SessionBootView {
  const { status, unreachable, sessionFetching, bootAttempt } = useConsoleSession();
  // `unreachable` is the failed read's error or null; a stand-in session may leave it out.
  const facts = {
    status,
    unreachable: unreachable !== null && unreachable !== undefined,
    fetching: sessionFetching === true,
  };
  const waiting = sessionBootWaiting(facts);
  const [limitOf, setLimitOf] = useState<number | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const cancel = startSessionBootLimit(() => setLimitOf(bootAttempt));
    // The limit belongs to one attempt and one wait: a Retry, or a wait that ended, starts clean.
    return () => {
      cancel();
      setLimitOf(null);
    };
  }, [waiting, bootAttempt]);
  const timedOut = waiting && limitOf === bootAttempt;
  return sessionBootView({ ...facts, timedOut });
}

/**
 * What a gate renders while the session is not ready: `wait` (the gate's own loading screen) or the
 * outage state. `station`: the check-in station, which is family-facing and offers no link out.
 */
export function SessionBootScreen({
  boot,
  wait,
  station = false,
}: {
  boot: Exclude<SessionBootView, { kind: "go" }>;
  wait: ReactNode;
  station?: boolean;
}) {
  return boot.kind === "wait" ? wait : <SessionOutage reason={boot.reason} station={station} />;
}

/**
 * The full-page outage state, with Retry and (outside the station) the status page. `onRetry`: what
 * Retry asks again when it is not the console session (the station hold's own identity check).
 */
export function SessionOutage({
  reason,
  station = false,
  onRetry,
}: {
  reason: SessionOutageReason;
  station?: boolean;
  onRetry?: () => void;
}) {
  const t = useT();
  const { retrySession } = useConsoleSession();
  return (
    <StatePage
      actions={
        <>
          <Button
            aria-label={t("console.outage.retryLabel")}
            className="min-h-11 sm:min-h-9"
            variant="primary"
            onPress={onRetry ?? retrySession}
          >
            {t("console.outage.retry")}
          </Button>
          {station ? null : (
            <ExternalLink button="secondary" className="min-h-11 sm:min-h-9" href={STATUS_URL}>
              {t("support.help.systemStatus")}
            </ExternalLink>
          )}
        </>
      }
      body={t("console.outage.body")}
      fullScreen
      illustration="error"
      testId="console-outage"
      title={t("console.outage.title")}
    >
      <Notice
        className="mt-2 w-full max-w-md text-start"
        data-testid="console-outage-reason"
        kind="danger"
      >
        {reason === "timeout"
          ? t("console.outage.reason.timeout")
          : t("console.outage.reason.failed")}
      </Notice>
    </StatePage>
  );
}
