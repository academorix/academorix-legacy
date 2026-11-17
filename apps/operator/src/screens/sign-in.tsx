import { isIdentityError, passkeyErrorName } from "@academorix/identity";
import { ArrowLeft, CircleInfo, Fingerprint } from "@gravity-ui/icons";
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

import { AuthFrame } from "@/components/auth-frame";
import type { SessionEnd } from "@/lib/access";
import { identity } from "@/lib/backend";
import { useI18n } from "@/lib/i18n";
import {
  afterSignIn,
  classify,
  cleanCode,
  codeComplete,
  resendWait,
  validEmail,
  type Step,
} from "@/lib/sign-in";
import { TextDivider } from "@/ui";

/*
 * Operator sign-in on `ops.` (ADR-0015, rule 7). Two ways in and no password:
 *   1. a passkey (the button, or the browser's autofill on the email field);
 *   2. the work email: "Send me a code", then the six digits typed here, on this origin (the
 *      Worker's cookie proxy only sees requests made from it, so there is no link).
 * The answer to "send a code" is the same for every address (only roster accounts get one), and
 * every refusal of a code has one wording. A code session has no second factor: the operator gate
 * that follows (`screens/access.tsx`) asks for the second step, or makes a new operator add one.
 * No sign-up, no magic link, no social sign-in. Nothing typed here is stored, logged or put in
 * a URL.
 */

type Busy = "send" | "code" | "passkey" | null;

export function SignIn({ end, onSignedIn }: { end: SessionEnd; onSignedIn: () => void }) {
  const { t, locale } = useI18n();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [emailError, setEmailError] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  // Each step moves focus to its heading so a screen reader hears where it is.
  useEffect(() => {
    if (step !== "email") heading.current?.focus();
  }, [step]);

  // The resend cooldown ticks down once a second.
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  async function passkey() {
    setBusy("passkey");
    setProblem(null);
    try {
      const outcome = await identity.signInPasskey(
        validEmail(email) ? { email: email.trim() } : {},
      );
      if (afterSignIn(outcome) === "signed_in") onSignedIn();
      else setProblem(t("ops.signIn.failed"));
    } catch (e) {
      const c = classify(e);
      if (c.problem === "network") setProblem(t("auth.error.network"));
      else if (c.problem === "cancelled" || isIdentityError(e, "cancelled"))
        setProblem(t("auth.signIn.error.passkeyCancelled"));
      else {
        const key = `auth.passkey.error.${passkeyErrorName(e)}`;
        setProblem(t.dynamic(key, key));
      }
    } finally {
      setBusy(null);
    }
  }

  // The browser's passkey autofill on the email field (conditional UI): picking one signs in.
  const onSigned = useRef(onSignedIn);
  onSigned.current = onSignedIn;
  useEffect(() => {
    if (step !== "email") return;
    let live = true;
    void (async () => {
      try {
        if (!(await window.PublicKeyCredential?.isConditionalMediationAvailable?.())) return;
        if (!live) return;
        const outcome = await identity.signInPasskey({ autoFill: true });
        if (live && afterSignIn(outcome) === "signed_in") onSigned.current();
      } catch {
        /* dismissed or superseded by an explicit sign-in */
      }
    })();
    return () => {
      live = false;
    };
  }, [step]);

  async function sendCode() {
    if (!validEmail(email)) return setEmailError(true);
    setEmailError(false);
    setBusy("send");
    setProblem(null);
    try {
      const r = await identity.requestOperatorSignIn({ email: email.trim(), locale });
      setWait(resendWait(r.resendInSeconds));
      setCode("");
      setStep("code");
    } catch (e) {
      const c = classify(e);
      setProblem(
        c.problem === "network"
          ? t("auth.error.network")
          : c.problem === "rate_limited"
            ? t("auth.field.rateLimited")
            : t("ops.signIn.requestFailed"),
      );
    } finally {
      setBusy(null);
    }
  }

  async function verify(value: string) {
    if (!codeComplete("code", value)) return setProblem(t("auth.twoFactor.empty"));
    setBusy("code");
    setProblem(null);
    try {
      await identity.signInWithEmailCode({ email: email.trim(), code: value });
      onSignedIn();
    } catch (e) {
      const c = classify(e);
      setCode("");
      // One wording for a wrong, expired, used or unknown code (the server says no more either).
      setProblem(
        c.problem === "network"
          ? t("auth.error.network")
          : c.problem === "rate_limited"
            ? t("auth.twoFactor.rateLimited")
            : t("ops.signIn.codeRefused"),
      );
    } finally {
      setBusy(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step === "email") return sendCode();
    await verify(code);
  }

  function back() {
    setStep("email");
    setCode("");
    setProblem(null);
    setWait(0);
  }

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
              {step === "email" ? t("ops.signIn.title") : t("ops.signIn.codeTitle")}
            </h1>
            <p className="text-sm text-muted">
              {step === "email" ? t("ops.signIn.body") : t("ops.signIn.codeSent")}
            </p>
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
          ) : (
            <>
              <p className="min-w-0 truncate text-sm font-medium" dir="ltr">
                {email.trim()}
              </p>
              <div className="space-y-2">
                <Label htmlFor="ops-otp">{t("ops.signIn.codeLabel")}</Label>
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
            </>
          )}

          {problem ? (
            <p className="text-sm text-danger" role="alert">
              {problem}
            </p>
          ) : null}

          <Button
            fullWidth
            isPending={busy === "send" || busy === "code"}
            type="submit"
            variant="primary"
          >
            {step === "email" ? t("ops.signIn.sendCode") : t("ops.signIn.verify")}
          </Button>

          {step === "code" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button size="sm" variant="ghost" onPress={back}>
                <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("ops.signIn.changeEmail")}
              </Button>
              <Button
                isDisabled={wait > 0 || busy !== null}
                size="sm"
                variant="ghost"
                onPress={() => void sendCode()}
              >
                {wait > 0 ? t("ops.signIn.resendIn", { seconds: wait }) : t("ops.signIn.resend")}
              </Button>
            </div>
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
        </form>
      </Card>
      <p className="text-center text-xs text-muted">{t("ops.signIn.noAccount")}</p>
    </AuthFrame>
  );
}
