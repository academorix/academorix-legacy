import { isApiError, stableErrorCode } from "@academorix/api";
import { firstPasswordProblem } from "@academorix/identity";
import { useResetPassword, useSignupAvailability } from "@academorix/api/react";
import { CircleCheck, CircleExclamation } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router";

import { authErrors } from "@/components/auth/field-errors";
import { PolicyChecklist, usePasswordPolicy } from "@/components/auth/policy-checklist";
import { PasswordField } from "@/components/password-field/password-field";
import { SignupShell } from "@/components/signup/signup-shell";
import { TurnstileField } from "@/components/signup/turnstile-field";
import { useI18n } from "@/components/i18n/i18n";
import { dropCredential, heldCredential } from "@/functions/link-credentials";
import { isNetworkFailure } from "@/functions/network-error.function";
import { turnstileMode, turnstileRefusalCode } from "@/functions/turnstile.function";

const RESET_PATH = "/reset-password";

/*
 * /reset-password (public): the page the reset email links to — `#token=…` (ACA-2952: the token in
 * the fragment, never the path or query; the Worker redirects an older `?token=…` link to it), or
 * `?error=INVALID_TOKEN` when Better Auth already refused the link. Boot takes the token out of the
 * address bar before anything else reads it (lib/link-credentials.ts); the page reads it once into
 * state, and drops it once the password is set. New password + confirmation → `resetPassword`; the server signs
 * the account's other sessions out. The rule is the account's effective Password Policy (spec
 * 044: the Platform Minimum, or a stricter academy minimum), shown as a live checklist; the
 * server repeats it and adds the breach check. A spent or expired token shows the
 * "invalid link" state with a way to request a new one.
 *
 * Cloudflare Turnstile (ACA-2952 wave 2): while the server asks (`passwordCaptcha`), the widget
 * (action `password-reset-confirm`) renders above the button and its single-use token goes along.
 */

type View = "form" | "invalid" | "done";
type Field = "password" | "confirm";

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reset = useResetPassword();

  // Read once: boot already took it out of the address (ACA-2952); an error answer has none.
  const [token] = useState(() => {
    const value = heldCredential(RESET_PATH, "token");
    return value && params.get("error") === null ? value : null;
  });
  const [view, setView] = useState<View>(token ? "form" : "invalid");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const captcha = turnstileMode(useSignupAvailability().data?.passwordCaptcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const policy = usePasswordPolicy(token);
  const MIN = policy.minLength;
  const MAX = policy.maxLength;

  useEffect(() => {
    if (params.has("token") || params.has("error")) void navigate(RESET_PATH, { replace: true });
  }, [params, navigate]);

  // A state change (invalid link, success) moves focus to its heading.
  useEffect(() => {
    if (view !== "form") headingRef.current?.focus();
  }, [view]);

  const lengthError = t("console.passwordReset.error.passwordLength", { min: MIN, max: MAX });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!token) return setView("invalid");
    const next: Partial<Record<Field, string>> = {};
    const problem = firstPasswordProblem(policy, password);
    if (problem?.id === "not_common") next.password = t("auth.password.common");
    else if (problem) next.password = lengthError;
    if (confirm !== password) next.confirm = t("console.passwordReset.error.mismatch");
    setErrors(next);
    setFormError(null);
    if (next.password || next.confirm) return;
    if (captcha === "unconfigured") return setFormError(t("console.turnstile.unconfigured"));
    if (captcha === "on" && !turnstileToken) return setFormError(t("console.turnstile.required"));
    reset.mutate(
      {
        token,
        newPassword: password,
        ...(captcha === "on" && turnstileToken ? { turnstileToken } : {}),
      },
      {
        onSettled: () => {
          // A token is single use: ask the widget for a new one (a no-op while it is off).
          if (captcha === "on") setTurnstileReset((n) => n + 1);
        },
        onSuccess: () => {
          dropCredential(RESET_PATH);
          setPassword("");
          setConfirm("");
          setView("done");
        },
        onError: (err) => {
          // The check was refused: its own words, not "invalid link" or "try again".
          const refused = turnstileRefusalCode(stableErrorCode(err));
          if (refused)
            return setFormError(
              t.dynamic(`error.code.${refused}`, t("console.passwordReset.error.generic")),
            );
          // Server codes → the password field, in the person's language (field-errors.ts).
          const mapped = authErrors(err, "reset");
          if (mapped.expired) return setView("invalid");
          // "Your organisation signs you in with SSO": no password to set for such a member.
          if (mapped.form === "auth.password.orgSso")
            return setFormError(t("auth.password.orgSso"));
          const key = mapped.fields.password;
          if (key)
            return setErrors({
              password: key === "auth.field.password.length" ? lengthError : t.dynamic(key, key),
            });
          setFormError(
            isApiError(err, "resource_exhausted")
              ? t("console.passwordReset.error.rateLimited")
              : isNetworkFailure(err)
                ? t("auth.error.network")
                : t("console.passwordReset.error.generic"),
          );
        },
      },
    );
  };

  return (
    <SignupShell context="recovery" docTitle={t("console.passwordReset.docTitle")}>
      {view === "invalid" ? (
        <Card className="space-y-4 p-5">
          <div aria-live="polite" className="space-y-2" role="status">
            <CircleExclamation aria-hidden className="size-7 text-warning" />
            <h1 ref={headingRef} className="type-h3 outline-none" tabIndex={-1}>
              {t("console.passwordReset.invalid.title")}
            </h1>
            <p className="type-small text-muted">{t("console.passwordReset.invalid.body")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <RouterLink className="button button--primary" to="/forgot-password">
              {t("console.passwordReset.invalid.request")}
            </RouterLink>
            <RouterLink className="button button--secondary" to="/sign-in">
              {t("console.passwordReset.backToSignIn")}
            </RouterLink>
          </div>
        </Card>
      ) : view === "done" ? (
        <Card className="space-y-4 p-6 text-center">
          <div aria-live="polite" className="space-y-2" role="status">
            <CircleCheck aria-hidden className="mx-auto size-10 text-success" />
            <h1 ref={headingRef} className="type-h3 outline-none" tabIndex={-1}>
              {t("console.passwordReset.reset.doneTitle")}
            </h1>
            <p className="type-small text-muted">{t("console.passwordReset.reset.done")}</p>
          </div>
          <RouterLink className="button button--primary w-full justify-center" to="/sign-in">
            {t("console.passwordReset.reset.signIn")}
          </RouterLink>
        </Card>
      ) : (
        <Card className="space-y-4 p-5">
          <div className="space-y-1">
            <h1 className="type-h3">{t("console.passwordReset.reset.title")}</h1>
            <p className="type-small text-muted">
              {t("console.passwordReset.reset.body", { min: MIN, max: MAX })}
            </p>
          </div>
          <form noValidate className="space-y-3" onSubmit={submit}>
            <PasswordField
              autoFocus
              isRequired
              autoComplete="new-password"
              errorMessage={errors.password}
              isInvalid={Boolean(errors.password)}
              label={t("console.passwordReset.reset.newPassword")}
              maxLength={MAX}
              name="new-password"
              value={password}
              visible={visible}
              onChange={(v) => {
                setPassword(v);
                setErrors((e) => ({ ...e, password: undefined }));
              }}
              onVisibleChange={setVisible}
            />
            <PolicyChecklist password={password} policy={policy} />
            {/* One toggle shows both fields (the confirmation follows the new password). */}
            <PasswordField
              isRequired
              autoComplete="new-password"
              errorMessage={errors.confirm}
              isInvalid={Boolean(errors.confirm)}
              label={t("console.passwordReset.reset.confirmPassword")}
              maxLength={MAX}
              name="confirm-password"
              showToggle={false}
              value={confirm}
              visible={visible}
              onChange={(v) => {
                setConfirm(v);
                setErrors((e) => ({ ...e, confirm: undefined }));
              }}
            />
            <TurnstileField
              action="password-reset-confirm"
              mode={captcha}
              resetKey={turnstileReset}
              onToken={setTurnstileToken}
            />
            {formError ? (
              <p aria-live="assertive" className="type-small text-danger" role="alert">
                {formError}
              </p>
            ) : null}
            <Button fullWidth isPending={reset.isPending} type="submit">
              {t("console.passwordReset.reset.submit")}
            </Button>
          </form>
        </Card>
      )}
    </SignupShell>
  );
}
