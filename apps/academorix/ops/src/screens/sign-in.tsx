import { isIdentityError, passkeyFailure } from "@academorix/identity";
import type { SignInOutcome } from "@academorix/identity";
import { createWebSafeStore } from "@academorix/logic/react";
import { OtherWays } from "@academorix/web-ui/lock";
import { ArrowLeft, CircleInfo, Fingerprint } from "@gravity-ui/icons";
import { Alert, Button, Card, FieldError, Input, InputOTP, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AuthFrame } from "@/components/auth-frame/auth-frame";
import type { SessionEnd } from "@/functions/access.function";
import { identity } from "@/functions/backend.function";
import { useI18n, useT } from "@/components/i18n/i18n";
import {
  challengeOf,
  CODE_REFUSAL_COPY,
  codeBlocked,
  codeRefusal,
  newVerifier,
  PENDING_KEY,
  readPending,
  requestProblemCopy,
  resendLeft,
  type CodeRefusal,
  type Pending,
} from "@/functions/passwordless.function";
import {
  afterPasskeyCancel,
  afterSignIn,
  classify,
  CODE_INPUT_PATTERN,
  cleanCode,
  codeComplete,
  nextStep,
  validEmail,
  type Classified,
  type Step,
  type StepEvent,
} from "@/functions/sign-in.function";
import { reportPasskeyFailure } from "@/functions/passkey-failure";
import { createSubmitGuard } from "@/functions/submit-guard.function";
import { TextDivider } from "@/components/ui";

/*
 * Operator sign-in on `ops.` (ADR-0015). Ops is passwordless (identity `operator-sign-in.ts`
 * refuses a password from this origin): email first, then the six-digit code from the sign-in
 * email, typed in this tab; or a passkey at any point. The code is bound to this tab by a random
 * verifier kept in session storage; the server only ever sees its SHA-256 (the challenge) until
 * the code is used. The session it makes carries no operator authority until a second factor is
 * proved: whether the account may use Ops (the roster, the second factor) is the server's answer
 * afterwards and is shown by the access screen, not decided here. No sign-up, no password, no
 * magic link and no social sign-in.
 */

type Busy = "request" | "code" | "passkey" | null;

/** This tab's pending request: the verifier and the address (never the code). */
const pendingStore = createWebSafeStore("session");

/** The request this tab made: when it was sent, when the code lapses, when a new one may be asked. */
interface Sent {
  at: number;
  expiresAt: number;
  resendSeconds: number;
}

const randomBytes = (b: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(b);
const sha256 = (d: Uint8Array<ArrayBuffer>) => crypto.subtle.digest("SHA-256", d);

export function SignIn({
  end,
  notice,
  onSignedIn,
}: {
  end: SessionEnd;
  /** Why the emailed link did not sign in (`screens/sign-in-link.tsx`); the code still works. */
  notice?: string;
  onSignedIn: () => void;
}) {
  const t = useT();
  const { locale } = useI18n();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<Busy>(null);
  const [emailError, setEmailError] = useState(false);
  // `neutral`: a closed passkey prompt's line (ui.md 5g.8): muted and `role="status"`, never red.
  const [problem, setProblem] = useState<{
    text: string;
    detail: string | null;
    neutral?: boolean;
  } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  // One code submit at a time: the field's last digit and Enter arrive in the same render.
  const guard = useRef(createSubmitGuard());

  const go = (event: StepEvent) => setStep((s) => nextStep(s, event));

  // Each step moves focus to its heading so a screen reader hears where it is.
  useEffect(() => {
    if (step !== "email") heading.current?.focus();
  }, [step]);

  // The resend countdown ticks only while there is one to show.
  const wait = sent ? resendLeft(sent.at, now, sent.resendSeconds) : 0;
  useEffect(() => {
    if (step !== "emailCode" || wait === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [step, wait]);

  const show = (c: Classified, context: "code" | "passkey") => {
    const text =
      c.problem === "invalid_code"
        ? t("auth.twoFactor.invalid")
        : c.problem === "rate_limited"
          ? t(context === "code" ? "auth.twoFactor.rateLimited" : "auth.field.rateLimited")
          : c.problem === "network"
            ? t("auth.error.network")
            : t("auth.signIn.error.generic");
    // The server's own words are shown only for a failure we have no better line for.
    setProblem({ text, detail: c.problem === "generic" ? c.detail : null });
  };

  const refuse = (r: CodeRefusal) => setProblem({ text: t(CODE_REFUSAL_COPY[r]), detail: null });

  const handle = (outcome: SignInOutcome) => {
    const next = afterSignIn(outcome);
    if (next.kind === "signed_in") {
      pendingStore.remove(PENDING_KEY);
      return onSignedIn();
    }
    if (next.kind === "second_factor") {
      setCode("");
      return go({ type: "second_factor", step: next.step });
    }
    setProblem({ text: t("auth.signIn.error.generic"), detail: null });
  };

  async function passkey(autoFill = false) {
    if (!autoFill) {
      setBusy("passkey");
      setProblem(null);
    }
    try {
      handle(
        await identity.signInPasskey(
          autoFill ? { autoFill: true } : validEmail(email) ? { email: email.trim() } : {},
        ),
      );
    } catch (e) {
      // The email field's passkey autofill is opportunistic: a dismissed prompt says nothing.
      if (autoFill) return;
      const c = classify(e);
      // Reported value-free whatever it was (ACA-2765), a closed prompt too.
      reportPasskeyFailure(e, "sign_in");
      // The one shared map; the emailed code is the other way in here.
      const failure = passkeyFailure(e, { ceremony: "sign_in", otherWay: true });
      // Closed, cancelled or timed out: not an error (ui.md 5g.8, the console's shared helper).
      const closed =
        c.problem === "cancelled" || isIdentityError(e, "cancelled") || failure.cancelled;
      if (c.problem === "network") show(c, "passkey");
      else if (closed) {
        // Back to where the person was: the emailed code is the other way in (ACA-2432).
        const next = afterPasskeyCancel(step, email);
        if (next.kind === "send_code") {
          await requestCode();
          return;
        }
        setProblem({ text: t(next.line), detail: null, neutral: true });
        if (next.focusEmail) emailInput.current?.focus();
      } else {
        // A real failure: one plain sentence from the shared map, no error name (ACA-2765).
        setProblem({ text: t(failure.copyKey), detail: null });
      }
    } finally {
      if (!autoFill) setBusy(null);
    }
  }

  const onOutcome = useRef(handle);
  // oxlint-disable-next-line react/refs -- latest-handler ref: passkey autofill calls the newest handler when a passkey is picked, never while rendering (auth: logic left as it is)
  onOutcome.current = handle;

  // The browser's passkey autofill on the email field (conditional UI): picking one signs in.
  const autofillStarted = useRef(false);
  useEffect(() => {
    if (step !== "email" || autofillStarted.current) return;
    let live = true;
    void (async () => {
      try {
        if (!(await window.PublicKeyCredential?.isConditionalMediationAvailable?.())) return;
      } catch {
        return;
      }
      if (!live) return;
      autofillStarted.current = true;
      try {
        const outcome = await identity.signInPasskey({ autoFill: true });
        if (live) onOutcome.current(outcome);
      } catch {
        /* dismissed or superseded by an explicit sign-in */
      } finally {
        autofillStarted.current = false;
      }
    })();
    return () => {
      live = false;
    };
    // `handle` only calls setters and the stable `onSignedIn`; the effect runs per step.
  }, [step]);

  /** Ask for the sign-in email: a fresh verifier for this tab, its SHA-256 to the server. */
  async function requestCode() {
    setBusy("request");
    setProblem(null);
    try {
      const verifier = newVerifier(randomBytes);
      const challenge = await challengeOf(verifier, sha256);
      const address = email.trim();
      const at = Date.now();
      const r = await identity.requestOperatorSignIn({ email: address, challenge, locale });
      // Kept only once the server took it, so a refused resend leaves the earlier request usable.
      const pending: Pending = { verifier, email: address, at };
      pendingStore.set(PENDING_KEY, pending);
      setSent({ at, expiresAt: at + r.expiresInSeconds * 1000, resendSeconds: r.resendInSeconds });
      setNow(Date.now());
      setCode("");
      go({ type: "code_requested" });
    } catch (err) {
      setProblem({ text: t(requestProblemCopy(err)), detail: null });
    } finally {
      setBusy(null);
    }
  }

  /**
   * Finish with the emailed code, from this tab (the verifier proves it is the tab that asked).
   * Guarded: the code is single-use, so a second send of it would only ever be refused.
   */
  function verifyEmailCode(value: string) {
    return guard.current.run(() => sendEmailCode(value));
  }

  async function sendEmailCode(value: string) {
    if (!sent) return go({ type: "restart" });
    if (!codeComplete("code", value))
      return setProblem({ text: t("auth.twoFactor.empty"), detail: null });
    const at = Date.now();
    const pending = readPending(pendingStore.getString(PENDING_KEY), at);
    const blocked = codeBlocked(pending, email, sent.expiresAt, at);
    if (blocked || !pending) return refuse(blocked ?? "other_browser");
    setBusy("code");
    setProblem(null);
    try {
      await identity.operatorSignInWithCode({
        email: pending.email,
        code: value,
        verifier: pending.verifier,
      });
      pendingStore.remove(PENDING_KEY);
      onSignedIn();
    } catch (err) {
      setCode("");
      refuse(codeRefusal(err, sent.expiresAt, Date.now()));
    } finally {
      setBusy(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (step === "email") {
      if (!validEmail(email)) return setEmailError(true);
      setEmailError(false);
      return requestCode();
    }
    if (step === "emailCode") return verifyEmailCode(code);
    await verify(code);
  }

  /** The authenticator step, for a sign-in that answered "second factor required". */
  function verify(value: string) {
    return guard.current.run(() => sendFactorCode(value));
  }

  async function sendFactorCode(value: string) {
    const factor = step === "backup" ? "backup_code" : "totp";
    if (!codeComplete(step === "backup" ? "backup" : "code", value))
      return setProblem({ text: t("auth.twoFactor.empty"), detail: null });
    setBusy("code");
    setProblem(null);
    try {
      handle(await identity.verify2FA({ factor, code: value.trim() }));
    } catch (err) {
      show(classify(err), "code");
    } finally {
      setBusy(null);
    }
  }

  const restart = () => {
    pendingStore.remove(PENDING_KEY);
    setSent(null);
    setCode("");
    setProblem(null);
    go({ type: "restart" });
  };

  const title =
    step === "email"
      ? t("ops.signIn.title")
      : step === "emailCode"
        ? t("ops.signIn.codeTitle")
        : step === "code"
          ? t("auth.twoFactor.title")
          : t("auth.twoFactor.backupTitle");
  const body =
    step === "email"
      ? t("ops.signIn.body")
      : step === "emailCode"
        ? t("ops.signIn.codeSent")
        : step === "code"
          ? t("ops.signIn.codeBody")
          : t("auth.twoFactor.backupBody");

  const otp = (id: string, label: string, onComplete: (value: string) => void) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <InputOTP
        autoComplete="one-time-code"
        autoFocus
        id={id}
        inputMode="numeric"
        isInvalid={problem !== null && !problem.neutral}
        maxLength={6}
        name="code"
        pattern={CODE_INPUT_PATTERN}
        value={code}
        onChange={(v) => setCode(cleanCode("code", v))}
        onComplete={(v) => onComplete(cleanCode("code", v))}
      >
        <InputOTP.Group dir="ltr">
          {[0, 1, 2].map((i) => (
            <InputOTP.Slot key={i} index={i} />
          ))}
        </InputOTP.Group>
        <InputOTP.Separator />
        <InputOTP.Group dir="ltr">
          {[3, 4, 5].map((i) => (
            <InputOTP.Slot key={i} index={i} />
          ))}
        </InputOTP.Group>
      </InputOTP>
    </div>
  );

  return (
    <AuthFrame>
      {end ? (
        <Alert status={end === "expired" ? "warning" : "accent"}>
          <Alert.Indicator>
            <CircleInfo aria-hidden className="size-4" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>
              {t(end === "expired" ? "ops.signIn.expiredTitle" : "ops.signIn.signedOutTitle")}
            </Alert.Title>
            <Alert.Description>
              {t(end === "expired" ? "ops.signIn.expiredBody" : "ops.signIn.signedOutBody")}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {notice ? (
        <Alert status="warning">
          <Alert.Indicator>
            <CircleInfo aria-hidden className="size-4" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>{t("ops.signIn.linkTitle")}</Alert.Title>
            <Alert.Description>{notice}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <Card className="p-6">
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
          <div className="space-y-1">
            <h1
              ref={heading}
              className="font-display text-2xl font-extrabold uppercase outline-none"
              tabIndex={-1}
            >
              {title}
            </h1>
            <p className="text-sm text-muted">{body}</p>
          </div>

          {step === "email" ? (
            <TextField
              fullWidth
              isInvalid={emailError}
              isRequired
              name="email"
              type="email"
              value={email}
              onChange={(v) => {
                setEmail(v);
                setEmailError(false);
              }}
            >
              <Label>{t("ops.signIn.email")}</Label>
              <Input ref={emailInput} autoFocus autoComplete="username webauthn" dir="ltr" />
              <FieldError>{t("auth.signIn.error.email")}</FieldError>
            </TextField>
          ) : null}

          {step === "emailCode" ? (
            <>
              <p className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium" dir="ltr">
                  {email.trim()}
                </span>
                <Button size="sm" variant="ghost" onPress={restart}>
                  {t("ops.signIn.changeEmail")}
                </Button>
              </p>
              {/* oxlint-disable-next-line react/refs -- the code field's handlers read refs when a code is entered, never while rendering (auth: logic left as it is) */}
              {otp("ops-email-code", t("ops.signIn.codeLabel"), (v) => void verifyEmailCode(v))}
            </>
          ) : null}

          {/* oxlint-disable-next-line react/refs -- the code field's handlers read refs when a code is entered, never while rendering (auth: logic left as it is) */}
          {step === "code" ? otp("ops-otp", t("auth.twoFactor.code"), (v) => void verify(v)) : null}

          {step === "backup" ? (
            <TextField
              fullWidth
              isInvalid={problem !== null && !problem.neutral}
              isRequired
              name="backupCode"
              value={code}
              onChange={(v) => setCode(cleanCode("backup", v))}
            >
              <Label>{t("auth.twoFactor.backupCode")}</Label>
              <Input
                autoFocus
                autoCapitalize="off"
                autoComplete="one-time-code"
                autoCorrect="off"
                className="font-mono tracking-[0.2em]"
                dir="ltr"
                spellCheck={false}
              />
            </TextField>
          ) : null}

          {problem ? (
            <div
              className={
                problem.neutral ? "space-y-1 text-sm text-muted" : "space-y-1 text-sm text-danger"
              }
              role={problem.neutral ? "status" : "alert"}
            >
              <p>{problem.text}</p>
              {problem.detail ? (
                <p className="text-xs" dir="auto">
                  {problem.detail}
                </p>
              ) : null}
            </div>
          ) : null}

          <Button
            fullWidth
            isPending={busy === "request" || busy === "code"}
            type="submit"
            variant="primary"
          >
            {step === "email"
              ? t("ops.signIn.sendCode")
              : step === "emailCode"
                ? t("ops.signIn.submit")
                : t("ops.signIn.verify")}
          </Button>

          {step === "emailCode" ? (
            <Button
              className="self-start"
              isDisabled={wait > 0 || busy !== null}
              isPending={busy === "request"}
              size="sm"
              variant="ghost"
              onPress={() => void requestCode()}
            >
              {wait > 0 ? t("ops.signIn.resendIn", { seconds: wait }) : t("ops.signIn.resend")}
            </Button>
          ) : null}

          {step === "code" || step === "backup" ? (
            // The shared "Use another way" (ACA-2707): this step is asked only of an account with an
            // authenticator app, whose enrolment issued backup codes, so these are its two ways.
            <OtherWays
              isDisabled={busy !== null}
              ways={[step === "code" ? "backup" : "totp"]}
              onPick={() => {
                go({ type: "switch_factor" });
                setCode("");
                setProblem(null);
              }}
            />
          ) : null}

          {typeof window.PublicKeyCredential !== "undefined" ? (
            <>
              <TextDivider>{t("auth.signIn.or")}</TextDivider>
              <Button
                fullWidth
                isPending={busy === "passkey"}
                type="button"
                variant="secondary"
                onPress={() => void passkey()}
              >
                <Fingerprint aria-hidden className="size-4" />
                {t("auth.signIn.passkey")}
              </Button>
            </>
          ) : null}
          {step === "code" || step === "backup" ? (
            <Button size="sm" variant="ghost" onPress={restart}>
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("auth.signIn.back")}
            </Button>
          ) : null}
        </form>
      </Card>
      <p className="text-center text-xs text-muted">{t("ops.signIn.noAccount")}</p>
    </AuthFrame>
  );
}
