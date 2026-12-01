import { isApiError, stableErrorCode } from "@academorix/api";
import { useRequestPasswordReset, useSignupAvailability } from "@academorix/api/react";
import { ArrowLeft, Envelope } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink, useLocation } from "react-router";

import { SignupShell } from "@/components/signup/signup-shell";
import { TurnstileField } from "@/components/signup/turnstile-field";
import { useI18n } from "@/components/i18n/i18n";
import { turnstileMode, turnstileRefusalCode } from "@/functions/turnstile.function";
import { authErrors } from "@/components/auth/field-errors";

/*
 * /forgot-password (public, like /sign-in): email → `requestPasswordReset` in the console's UI
 * language. The server answers `reset_sent` for every address, so the page always shows the
 * same confirmation — it never says whether an account exists. The emailed link opens
 * /reset-password. The sign-in page hands over the email it already has through router state
 * (never the URL).
 *
 * Cloudflare Turnstile (ACA-2952 wave 2): while the server asks (`passwordCaptcha`), the widget
 * (action `password-reset`) renders above the button and its single-use token goes with the request.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stateEmail(state: unknown): string {
  return typeof state === "object" &&
    state !== null &&
    "email" in state &&
    typeof state.email === "string"
    ? state.email
    : "";
}

export default function ForgotPasswordPage() {
  const { t, locale } = useI18n();
  const location = useLocation();
  const request = useRequestPasswordReset();
  const [email, setEmail] = useState(() => stateEmail(location.state));
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const sentRef = useRef<HTMLHeadingElement>(null);
  const captcha = turnstileMode(useSignupAvailability().data?.passwordCaptcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  // Move focus to the confirmation so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (sent) sentRef.current?.focus();
  }, [sent]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!EMAIL.test(address)) return setError(t("console.passwordReset.error.email"));
    if (captcha === "unconfigured") return setError(t("console.turnstile.unconfigured"));
    if (captcha === "on" && !turnstileToken) return setError(t("console.turnstile.required"));
    setError(null);
    request.mutate(
      {
        email: address,
        locale: locale === "ar" ? "ar" : "en",
        ...(captcha === "on" && turnstileToken ? { turnstileToken } : {}),
      },
      {
        onSuccess: () => setSent(true),
        onSettled: () => {
          // A token is single use: ask the widget for a new one (a no-op while it is off).
          if (captcha === "on") setTurnstileReset((n) => n + 1);
        },
        onError: (err) => {
          // Server codes → the email field, in the person's language (field-errors.ts).
          const m = authErrors(err, "forgot");
          const refused = turnstileRefusalCode(stableErrorCode(err));
          setError(
            refused
              ? t.dynamic(`error.code.${refused}`, t("console.passwordReset.error.generic"))
              : isApiError(err, "resource_exhausted")
                ? t("console.passwordReset.error.rateLimited")
                : m.fields.email
                  ? t.dynamic(m.fields.email, m.fields.email)
                  : m.form === "auth.error.network"
                    ? t("auth.error.network")
                    : t("console.passwordReset.error.generic"),
          );
        },
      },
    );
  };

  return (
    <SignupShell context="recovery" docTitle={t("console.passwordReset.docTitle")}>
      <Card className="space-y-4 p-5">
        {sent ? (
          <div aria-live="polite" className="space-y-3" role="status">
            <h1 ref={sentRef} className="type-h3 outline-none" tabIndex={-1}>
              {t("console.passwordReset.request.sentTitle")}
            </h1>
            <p className="flex items-start gap-2">
              <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t("console.passwordReset.request.sent")}</span>
            </p>
            <p className="type-small text-muted">{t("console.passwordReset.request.spam")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <RouterLink className="button button--primary" to="/sign-in">
                {t("console.passwordReset.backToSignIn")}
              </RouterLink>
              <Button
                variant="secondary"
                onPress={() => {
                  request.reset();
                  setSent(false);
                }}
              >
                {t("console.passwordReset.request.again")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <h1 className="type-h3">{t("console.passwordReset.request.title")}</h1>
              <p className="type-small text-muted">{t("console.passwordReset.request.body")}</p>
            </div>
            <form noValidate className="space-y-3" onSubmit={submit}>
              <TextField
                fullWidth
                isInvalid={Boolean(error)}
                isRequired
                name="email"
                type="email"
                value={email}
                onChange={(v) => {
                  setEmail(v);
                  setError(null);
                }}
              >
                <Label>{t("console.passwordReset.request.email")}</Label>
                <Input autoFocus autoComplete="username" dir="ltr" />
                <FieldError>{error}</FieldError>
              </TextField>
              <TurnstileField
                action="password-reset"
                mode={captcha}
                resetKey={turnstileReset}
                onToken={setTurnstileToken}
              />
              <Button fullWidth isPending={request.isPending} type="submit">
                {t("console.passwordReset.request.submit")}
              </Button>
            </form>
          </>
        )}
      </Card>
      {sent ? null : (
        <p className="text-center">
          <RouterLink
            className="type-small inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
            to="/sign-in"
          >
            <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
            {t("console.passwordReset.backToSignIn")}
          </RouterLink>
        </p>
      )}
    </SignupShell>
  );
}
