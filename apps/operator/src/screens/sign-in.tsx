import { isIdentityError, passkeyErrorName } from "@academorix/identity";
import type { SignInOutcome } from "@academorix/identity";
import { ArrowLeft, CircleInfo, Fingerprint, Smartphone } from "@gravity-ui/icons";
import {
  Alert,
  Button,
  Card,
  FieldError,
  Input,
  InputOTP,
  Label,
  REGEXP_ONLY_DIGITS,
  TextField,
} from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink } from "react-router";

import { AuthFrame } from "@/components/auth-frame";
import { PasswordField } from "@/components/password-field";
import type { SessionEnd } from "@/lib/access";
import { identity } from "@/lib/backend";
import { useT } from "@/lib/i18n";
import {
  afterSignIn,
  classify,
  cleanCode,
  codeComplete,
  otherFactor,
  validEmail,
  type Classified,
  type Step,
} from "@/lib/sign-in";

/*
 * Operator sign-in on `ops.` (ADR-0015). Email first, then the password, then — because every
 * operator action needs a second factor — the authenticator code (or a backup code), or a passkey
 * at any point. The session lands in host-only cookies through the Worker; whether the account
 * may use Ops (the roster, the second factor) is the server's answer afterwards and is shown by
 * the access screen, not decided here. No sign-up, no magic link and no social sign-in: those
 * cannot give an `ops.` session (the cookie proxy only sees requests made from this origin).
 */

type Busy = "continue" | "password" | "code" | "passkey" | null;

export function SignIn({ end, onSignedIn }: { end: SessionEnd; onSignedIn: () => void }) {
  const t = useT();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [emailError, setEmailError] = useState(false);
  const [problem, setProblem] = useState<{ text: string; detail: string | null } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Each step moves focus to its heading so a screen reader hears where it is.
  useEffect(() => {
    if (step !== "email") heading.current?.focus();
  }, [step]);

  const show = (c: Classified, context: "password" | "code" | "passkey") => {
    const text =
      c.problem === "credentials"
        ? t("auth.signIn.error.credentials")
        : c.problem === "invalid_code"
          ? t("auth.twoFactor.invalid")
          : c.problem === "rate_limited"
            ? t(context === "code" ? "auth.twoFactor.rateLimited" : "auth.field.rateLimited")
            : c.problem === "network"
              ? t("auth.error.network")
              : t("auth.signIn.error.generic");
    // The server's own words are shown only for a failure we have no better line for.
    setProblem({ text, detail: c.problem === "generic" ? c.detail : null });
  };

  const handle = (outcome: SignInOutcome) => {
    const next = afterSignIn(outcome);
    if (next.kind === "signed_in") return onSignedIn();
    if (next.kind === "second_factor") {
      setPassword("");
      setCode("");
      return setStep(next.step);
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
      if (c.problem === "network") show(c, "passkey");
      else if (c.problem === "cancelled" || isIdentityError(e, "cancelled"))
        setProblem({ text: t("auth.signIn.error.passkeyCancelled"), detail: null });
      else {
        const key = `auth.passkey.error.${passkeyErrorName(e)}`;
        setProblem({ text: t.dynamic(key, key), detail: null });
      }
    } finally {
      if (!autoFill) setBusy(null);
    }
  }

  const onOutcome = useRef(handle);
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (step === "email") {
      if (!validEmail(email)) return setEmailError(true);
      setEmailError(false);
      return setStep("password");
    }
    if (step === "password") {
      if (!password) return;
      setBusy("password");
      try {
        handle(await identity.signInPassword({ email: email.trim(), password }));
      } catch (err) {
        show(classify(err), "password");
      } finally {
        setBusy(null);
      }
      return;
    }
    await verify(code);
  }

  async function verify(value: string) {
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

  const title =
    step === "email" || step === "password"
      ? t("ops.signIn.title")
      : step === "code"
        ? t("auth.twoFactor.title")
        : t("auth.twoFactor.backupTitle");
  const body =
    step === "email"
      ? t("ops.signIn.body")
      : step === "password"
        ? t("ops.signIn.passwordBody")
        : step === "code"
          ? t("ops.signIn.codeBody")
          : t("auth.twoFactor.backupBody");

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
              <Input autoFocus autoComplete="username webauthn" dir="ltr" />
              <FieldError>{t("auth.signIn.error.email")}</FieldError>
            </TextField>
          ) : null}

          {step === "password" ? (
            <>
              <p className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium" dir="ltr">
                  {email.trim()}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setStep("email");
                    setPassword("");
                    setProblem(null);
                  }}
                >
                  {t("ops.signIn.changeEmail")}
                </Button>
              </p>
              <PasswordField
                autoFocus
                autoComplete="current-password"
                label={t("ops.signIn.password")}
                name="password"
                value={password}
                onChange={setPassword}
              />
            </>
          ) : null}

          {step === "code" ? (
            <div className="space-y-2">
              <Label htmlFor="ops-otp">{t("auth.twoFactor.code")}</Label>
              <InputOTP
                autoComplete="one-time-code"
                autoFocus
                id="ops-otp"
                inputMode="numeric"
                isInvalid={Boolean(problem)}
                maxLength={6}
                name="code"
                pattern={REGEXP_ONLY_DIGITS}
                value={code}
                onChange={(v) => setCode(cleanCode("code", v))}
                onComplete={(v) => void verify(v)}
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
          ) : null}

          {step === "backup" ? (
            <TextField
              fullWidth
              isInvalid={Boolean(problem)}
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
            <div className="space-y-1 text-sm text-danger" role="alert">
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
            isPending={busy === "password" || busy === "code"}
            type="submit"
            variant="primary"
          >
            {step === "email"
              ? t("auth.signIn.continue")
              : step === "password"
                ? t("ops.signIn.submit")
                : t("ops.signIn.verify")}
          </Button>

          {step === "password" ? (
            <RouterLink
              className="self-start text-sm text-link underline-offset-4 hover:underline"
              state={{ email: email.trim() }}
              to="/forgot-password"
            >
              {t("console.passwordReset.forgotLink")}
            </RouterLink>
          ) : null}

          {step === "code" || step === "backup" ? (
            <div className="flex flex-col items-start gap-1">
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  setStep(otherFactor(step));
                  setCode("");
                  setProblem(null);
                }}
              >
                <Smartphone aria-hidden className="size-4" />
                {t(step === "code" ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
              </Button>
            </div>
          ) : null}

          {typeof window.PublicKeyCredential !== "undefined" ? (
            <>
              <div className="flex items-center gap-3 text-xs text-muted" role="separator">
                <span className="h-px flex-1 bg-separator" />
                {t("auth.signIn.or")}
                <span className="h-px flex-1 bg-separator" />
              </div>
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
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                setStep("email");
                setPassword("");
                setCode("");
                setProblem(null);
              }}
            >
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
