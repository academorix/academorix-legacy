import { isApiError, stableErrorCode } from "@academorix/api";
import {
  useConfirmSecondFactor,
  useMe,
  useMySecurity,
  useRequestSecondFactorCode,
} from "@academorix/api/react";
import { isIdentityError, passkeyFailure } from "@academorix/identity";
import {
  CircleInfo,
  Envelope,
  Fingerprint,
  Key,
  Smartphone,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Modal, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";

import { Notice } from "@/components/platform";
import { ArrowButton } from "@/components/platform/arrow-link";
import { CodeField } from "@/components/platform/code-field";
import { identity } from "@/functions/identity.function";
import { reportPasskeyFailure } from "@/functions/passkey-failure";
import { useT } from "@/components/i18n/i18n";

import { useWidgetT } from "./strings";

/*
 * "Confirm it's you" (canvas EditorStepUp, and EmbedKeys' third dialog): the dialog the console
 * opens before an action that changes what every visitor sees (Take offline, Back to the classic
 * site) or where the booking form can appear (revoke a key). The server refused with
 * `step_up_required` (services/platform/service-kit/step-up.ts: a second factor proved in the last 10 minutes), or
 * the console already knows it will, and proving one here resolves: a passkey is a sign-in with
 * it, a code goes to `POST /identity/me/step-up`. Nothing is decided here: the server checks
 * again. Who and how is recorded in the audit log by the server.
 *
 * States, as drawn: choose a way; the six-box code (wrong code with the tries left, then the
 * lock); waiting for the passkey. A confirmed way is remembered for 10 minutes on this device
 * (`recentlyConfirmed`), so a second action in that time does not ask again; the server decides.
 */

/** True when a write was refused for want of a fresh second factor. */
export const needsStepUp = (e: unknown): boolean => stableErrorCode(e) === "step_up_required";

/**
 * The step-up code limit the server enforces (services/id/identity/src/modules/step_up/actions/step-up.action.ts
 * STEP_UP_LIMIT: 5 codes per person in 15 minutes); the board's "3 tries" is a sample. The count
 * is per person and the page only mirrors it: the server's `resource_exhausted` locks it too.
 */
export const STEP_UP_TRIES = 5;

/** "0:42": the time left before a new code may be asked for. */
const resendClock = (ms: number): string => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};
export const STEP_UP_LOCK_MINUTES = 15;
/** How long the success wave of the code field plays before the dialog closes. */
const SUCCESS_WAVE_MS = 700;
/** How long a confirmation stands (lib/step-up.ts), in minutes. */
export const STEP_UP_WINDOW_MINUTES = 10;

export type StepUpWay = "passkey" | "code";

/** What a person's wrong codes have come to, kept while the page lives. */
const tally = { misses: 0, lockedUntil: 0, confirmedAt: 0, way: "code" as StepUpWay };

const lockMinutesLeft = (): number =>
  tally.lockedUntil > Date.now() ? Math.ceil((tally.lockedUntil - Date.now()) / 60_000) : 0;

/** The way a confirmation was made, while it still stands (10 minutes on this device), else null. */
export function recentlyConfirmed(): StepUpWay | null {
  return tally.confirmedAt && Date.now() - tally.confirmedAt < STEP_UP_WINDOW_MINUTES * 60_000
    ? tally.way
    : null;
}

/** The server wanted a fresh factor anyway: forget the confirmation this page remembered. */
export function forgetConfirmation(): void {
  tally.confirmedAt = 0;
}

export function ConfirmItsYou({
  isOpen,
  what,
  detail,
  why,
  onConfirmed,
  onCancel,
}: {
  isOpen: boolean;
  /** "Revoke the Shop key" */
  what: string;
  /** "pk_live_ae1_Lp4z… · stops the widget on shop.elitesports.example" */
  detail: string;
  /** Why we ask here; the keys' own words when left out. */
  why?: string;
  onConfirmed: (way: StepUpWay) => void;
  onCancel: () => void;
}) {
  const w = useWidgetT();
  const t = useT();
  const me = useMe();
  const security = useMySecurity(isOpen);
  const stepUp = useConfirmSecondFactor();
  const sendCode = useRequestSecondFactorCode();
  // The emailed code: where it went (the address with its middle hidden), how long it works and
  // when a new one may be asked for.
  const [sent, setSent] = useState<{ to: string; minutes: number; resendAt: number } | null>(null);
  const [view, setView] = useState<"choose" | "code" | "waiting">("choose");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A closed or timed-out passkey prompt: the muted line, announced politely (ui.md 5g.8).
  const [notUsed, setNotUsed] = useState(false);
  const [wrong, setWrong] = useState(false);
  // The server took the code: the cells wave once (code-field.css) before the dialog closes.
  const [accepted, setAccepted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const user = me.data?.user;
  const hasPasskey =
    (security.data?.passkeys ?? 0) > 0 && typeof window.PublicKeyCredential !== "undefined";
  const hasCode = security.data?.totp === true;
  const locked = lockMinutesLeft();

  // "Send a new code in 0:42" counts down by the second while a code is waiting.
  useEffect(() => {
    if (!sent || sent.resendAt <= Date.now()) return;
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= sent.resendAt) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [sent]);

  // The lock counts down in whole minutes while the dialog is open.
  useEffect(() => {
    if (!isOpen || !locked) return;
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [isOpen, locked]);

  const reset = () => {
    setSent(null);
    setView("choose");
    setCode("");
    setError(null);
    setNotUsed(false);
    setWrong(false);
    setAccepted(false);
    setBusy(false);
  };
  const close = () => {
    reset();
    onCancel();
  };
  const done = (way: StepUpWay) => {
    tally.misses = 0;
    tally.lockedUntil = 0;
    tally.confirmedAt = Date.now();
    tally.way = way;
    reset();
    onConfirmed(way);
  };

  async function passkey() {
    setView("waiting");
    setError(null);
    setNotUsed(false);
    try {
      const outcome = await identity.signInPasskey();
      if (outcome.status === "signed_in") return done("passkey");
      setError(w("console.website.widgets.confirm.failed"));
    } catch (e) {
      // The one shared map (ACA-2765): the emailed code is always the other way here.
      reportPasskeyFailure(e, "sign_in");
      const failure = passkeyFailure(e, { ceremony: "sign_in", otherWay: true });
      if (isIdentityError(e, "cancelled") || failure.cancelled) setNotUsed(true);
      else
        setError(
          isIdentityError(e) && failure.name === "UnknownError"
            ? w("console.website.widgets.confirm.failed")
            : t(failure.copyKey),
        );
    }
    setView("choose");
  }

  /** Email a code to the member's own address, then ask for it (the other way besides a passkey). */
  async function emailCode() {
    if (lockMinutesLeft()) return setView("code");
    setError(null);
    setNotUsed(false);
    setWrong(false);
    setCode("");
    try {
      const r = await sendCode.mutateAsync({});
      setSent({
        to: r.sentTo,
        minutes: r.expiresInMinutes,
        resendAt: Date.now() + r.resendAfterSeconds * 1000,
      });
      setView("code");
    } catch (e) {
      setError(
        isApiError(e, "resource_exhausted")
          ? t("console.website.stepUp.sendLimit")
          : t("console.website.stepUp.sendFailed"),
      );
    }
  }

  async function withCode() {
    if (lockMinutesLeft()) return;
    if (!/^\d{6}$/.test(code)) {
      setWrong(false);
      return setError(w("console.website.widgets.confirm.codeShape"));
    }
    setBusy(true);
    setError(null);
    setWrong(false);
    try {
      await stepUp.mutateAsync({ code });
      setAccepted(true);
      await new Promise((resolve) => window.setTimeout(resolve, SUCCESS_WAVE_MS));
      done("code");
    } catch (e) {
      setCode("");
      if (isApiError(e, "resource_exhausted")) {
        tally.misses = STEP_UP_TRIES;
        tally.lockedUntil = Date.now() + STEP_UP_LOCK_MINUTES * 60_000;
      } else {
        tally.misses += 1;
        if (tally.misses >= STEP_UP_TRIES)
          tally.lockedUntil = Date.now() + STEP_UP_LOCK_MINUTES * 60_000;
        setWrong(true);
      }
      setBusy(false);
    }
  }

  const triesLeft = Math.max(0, STEP_UP_TRIES - tally.misses);
  const slots = (disabled: boolean) => (
    <CodeField
      autoFocus={!disabled}
      isDisabled={disabled || (busy && !accepted)}
      label={w("console.website.widgets.confirm.codeLabel")}
      status={accepted ? "valid" : wrong ? "invalid" : "idle"}
      value={code}
      onChange={(v) => {
        setWrong(false);
        setError(null);
        setCode(v);
      }}
    />
  );

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(o) => (o ? null : close())}>
      <Modal.Container size="sm">
        <Modal.Dialog
          aria-label={w("console.website.widgets.confirm.title")}
          className="sm:max-w-[440px]"
          data-editor-modal=""
        >
          <Modal.CloseTrigger aria-label={w("console.website.widgets.dialog.close")} />
          <Modal.Header className="flex flex-row items-start gap-3">
            <Key aria-hidden className="mt-1 size-5 shrink-0 text-muted" />
            <span className="flex min-w-0 flex-col gap-1">
              <Modal.Heading className="type-body leading-snug font-semibold!">
                {w("console.website.widgets.confirm.title")}
              </Modal.Heading>
              {user ? (
                <span className="truncate type-caption text-muted">
                  {`${user.firstName} ${user.lastName}`.trim()}
                  {user.email ? (
                    <>
                      {" · "}
                      <bdi dir="ltr">{user.email}</bdi>
                    </>
                  ) : null}
                </span>
              ) : null}
            </span>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 rounded-control bg-surface-secondary p-3">
              <b className="type-small font-semibold!">{what}</b>
              <span className="type-small text-muted">{detail}</span>
            </div>
            {security.isPending ? (
              <p className="type-small flex items-center gap-2 text-muted" role="status">
                <Spinner size="sm" />
                {w("console.website.widgets.loading")}
              </p>
            ) : view === "waiting" ? (
              <div
                aria-live="polite"
                className="flex flex-col items-center gap-2 py-2 text-center"
                role="status"
              >
                <Key aria-hidden className="size-5 text-muted" />
                <b className="type-small font-semibold!">
                  {t("console.website.stepUp.waitingTitle")}
                </b>
                <span className="type-small text-muted">
                  {t("console.website.stepUp.waitingBody")}
                </span>
                <Button
                  fullWidth
                  className="mt-2"
                  variant="outline"
                  onPress={() => void emailCode()}
                >
                  {t("console.website.stepUp.emailInstead")}
                </Button>
              </div>
            ) : view === "code" ? (
              <div className="flex flex-col gap-3">
                {locked ? (
                  <Notice kind="danger">
                    <span className="grid gap-1">
                      <b className="font-semibold">{t("console.website.stepUp.lockedTitle")}</b>
                      <span>{t("console.website.stepUp.lockedBody", { minutes: locked })}</span>
                    </span>
                  </Notice>
                ) : sent ? (
                  <p className="type-small">
                    {t("console.website.stepUp.sentIntro", { to: sent.to, minutes: sent.minutes })}
                  </p>
                ) : (
                  <p className="type-small">{t("console.website.stepUp.codeIntro")}</p>
                )}
                {slots(locked > 0)}
                {accepted ? (
                  <p className="sr-only" role="status">
                    {t("console.website.stepUp.accepted")}
                  </p>
                ) : null}
                {wrong && !locked ? (
                  <p className="type-small flex items-center gap-1.5 text-danger" role="alert">
                    <TriangleExclamation aria-hidden className="size-4 shrink-0" />
                    {t("console.website.stepUp.wrong", { count: triesLeft })}
                  </p>
                ) : null}
                {error ? (
                  <p className="type-small text-danger" role="alert">
                    {error}
                  </p>
                ) : null}
                {!locked && sent ? (
                  <span className="type-small flex flex-wrap items-center gap-x-4 gap-y-1">
                    {sent.resendAt > now ? (
                      <span className="text-muted" role="status">
                        {t("console.website.stepUp.resendIn", {
                          time: resendClock(sent.resendAt - now),
                        })}
                      </span>
                    ) : (
                      <ArrowButton isDisabled={sendCode.isPending} onPress={() => void emailCode()}>
                        {t("console.website.stepUp.sendNew")}
                      </ArrowButton>
                    )}
                  </span>
                ) : null}
                {hasPasskey ? (
                  locked ? (
                    <Button fullWidth onPress={() => void passkey()}>
                      <Fingerprint aria-hidden className="size-4" />
                      {w("console.website.widgets.confirm.passkey")}
                    </Button>
                  ) : (
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      <ArrowButton onPress={() => void passkey()}>
                        {t("console.website.stepUp.passkeyInstead")}
                      </ArrowButton>
                    </span>
                  )
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {hasPasskey ? (
                  <Button fullWidth onPress={() => void passkey()}>
                    <Fingerprint aria-hidden className="size-4" />
                    {w("console.website.widgets.confirm.passkey")}
                  </Button>
                ) : null}
                <Button
                  fullWidth
                  isPending={sendCode.isPending}
                  variant={hasPasskey ? "outline" : "primary"}
                  onPress={() => void emailCode()}
                >
                  <Envelope aria-hidden className="size-4" />
                  {user?.email
                    ? t("console.website.stepUp.sendTo", { email: user.email })
                    : t("console.website.stepUp.send")}
                </Button>
                {hasCode ? (
                  <Button fullWidth variant="outline" onPress={() => setView("code")}>
                    <Smartphone aria-hidden className="size-4" />
                    {w("console.website.widgets.confirm.code")}
                  </Button>
                ) : null}
                {notUsed ? (
                  <p className="type-small text-muted" role="status">
                    {t("passkey.failure.notUsedOther")}
                  </p>
                ) : null}
                {error ? (
                  <p className="type-small text-danger" role="alert">
                    {error}
                  </p>
                ) : null}
              </div>
            )}
            {view === "choose" ? (
              <p className="type-small flex items-start gap-2 text-muted">
                <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{why ?? w("console.website.widgets.confirm.why")}</span>
              </p>
            ) : null}
          </Modal.Body>
          <Modal.Footer className="flex items-center gap-2">
            <span className="type-caption grow text-muted">
              {w("console.website.widgets.confirm.recorded")}
            </span>
            <Button variant="outline" onPress={close}>
              {w("console.website.widgets.dialog.cancel")}
            </Button>
            {view === "code" ? (
              <Button
                isDisabled={locked > 0 || code.length < 6}
                isPending={busy}
                variant="primary"
                onPress={() => void withCode()}
              >
                {t("console.website.stepUp.confirm")}
              </Button>
            ) : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
