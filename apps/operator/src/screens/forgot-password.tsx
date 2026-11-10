import { useRequestPasswordReset } from "@academorix/api/react";
import { ArrowLeft, Envelope } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink, useLocation } from "react-router";

import { AuthFrame } from "@/components/auth-frame";
import { useI18n } from "@/lib/i18n";
import { classify, validEmail } from "@/lib/sign-in";

/*
 * "Forgot password?" (public). The same identity endpoint the console uses: it emails a reset
 * link and answers the same for every address, so this page never says whether an account
 * exists. An operator account is a normal identity account, so it needs no special case. The
 * link opens the sign-in host's reset page (the server picks it, never this page); once the new
 * password is set, the operator comes back here and signs in with it and their second factor.
 * The sign-in screen hands the address over through router state, never the URL.
 */

const stateEmail = (state: unknown): string =>
  typeof state === "object" && state !== null && "email" in state && typeof state.email === "string"
    ? state.email
    : "";

export function ForgotPasswordScreen() {
  const { t, locale } = useI18n();
  const request = useRequestPasswordReset();
  const location = useLocation();
  const [email, setEmail] = useState(() => stateEmail(location.state));
  const [invalid, setInvalid] = useState(false);
  const [sent, setSent] = useState(false);
  const sentHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (sent) sentHeading.current?.focus();
  }, [sent]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!validEmail(email)) return setInvalid(true);
    setInvalid(false);
    request.mutate(
      { email: email.trim(), locale: locale === "ar" || locale === "ru" ? locale : "en" },
      { onSuccess: () => setSent(true) },
    );
  };

  const failure = request.error ? classify(request.error) : null;

  return (
    <AuthFrame>
      <Card className="space-y-4 p-6">
        {sent ? (
          <div aria-live="polite" className="space-y-3" role="status">
            <h1
              ref={sentHeading}
              className="font-display text-2xl font-extrabold uppercase outline-none"
              tabIndex={-1}
            >
              {t("console.passwordReset.request.sentTitle")}
            </h1>
            <p className="flex items-start gap-2 text-sm">
              <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t("console.passwordReset.request.sent")}</span>
            </p>
            <p className="text-sm text-muted">{t("ops.reset.sentNext")}</p>
            <p className="text-sm text-muted">{t("console.passwordReset.request.spam")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <RouterLink className="button button--primary" to="/">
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
              <h1 className="font-display text-2xl font-extrabold uppercase">
                {t("console.passwordReset.request.title")}
              </h1>
              <p className="text-sm text-muted">{t("ops.reset.requestBody")}</p>
            </div>
            <form noValidate className="space-y-3" onSubmit={submit}>
              <TextField
                fullWidth
                isInvalid={invalid}
                isRequired
                name="email"
                type="email"
                value={email}
                onChange={(v) => {
                  setEmail(v);
                  setInvalid(false);
                }}
              >
                <Label>{t("ops.signIn.email")}</Label>
                <Input autoFocus autoComplete="username" dir="ltr" />
                <FieldError>{t("console.passwordReset.error.email")}</FieldError>
              </TextField>
              {failure ? (
                <div className="space-y-1 text-sm text-danger" role="alert">
                  <p>
                    {failure.problem === "rate_limited"
                      ? t("console.passwordReset.error.rateLimited")
                      : failure.problem === "network"
                        ? t("auth.error.network")
                        : t("console.passwordReset.error.generic")}
                  </p>
                  {failure.problem === "generic" && failure.detail ? (
                    <p className="text-xs" dir="auto">
                      {failure.detail}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <Button fullWidth isPending={request.isPending} type="submit" variant="primary">
                {t("console.passwordReset.request.submit")}
              </Button>
            </form>
          </>
        )}
      </Card>
      {sent ? null : (
        <p className="text-center">
          <RouterLink
            className="inline-flex items-center gap-1 text-sm text-link underline-offset-4 hover:underline"
            to="/"
          >
            <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
            {t("console.passwordReset.backToSignIn")}
          </RouterLink>
        </p>
      )}
    </AuthFrame>
  );
}
