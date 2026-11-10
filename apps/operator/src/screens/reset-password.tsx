import { useResetPassword } from "@academorix/api/react";
import {
  firstPasswordProblem,
  PLATFORM_PASSWORD_MINIMUM,
  type PasswordPolicy,
} from "@academorix/identity";
import { CircleCheck, CircleExclamation } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth-frame";
import { PasswordField } from "@/components/password-field";
import { identity } from "@/lib/backend";
import { useI18n } from "@/lib/i18n";
import { classify, resetLinkExpired } from "@/lib/sign-in";

/*
 * Choose a new password, from a reset link's `?token=…` (or `?error=…` when the server already
 * refused the link). The token is read once into memory and dropped from the address bar so it
 * does not linger in history. The rule is the account's effective password policy (the server's
 * answer for the token, else the platform minimum); the server repeats it, adds the breach check
 * and signs the account's other sessions out. A spent or expired link shows what to do next.
 * Today the emailed link opens the sign-in host's own reset page (the server chooses it); this
 * page serves a link that lands on `ops.` and is otherwise a safe, working twin of it.
 */

type View = "form" | "invalid" | "done";
const PLATFORM: PasswordPolicy = { ...PLATFORM_PASSWORD_MINIMUM };

export function ResetPasswordScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reset = useResetPassword();
  const [token] = useState(() => {
    const value = params.get("token");
    return value && params.get("error") === null ? value : null;
  });
  const [view, setView] = useState<View>(token ? "form" : "invalid");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<{ text: string; detail: string | null } | null>(null);
  const [policy, setPolicy] = useState<PasswordPolicy>(PLATFORM);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (params.has("token") || params.has("error"))
      void navigate("/reset-password", { replace: true });
  }, [params, navigate]);

  // The account's own rule for this link; the platform minimum stands in until it answers.
  useEffect(() => {
    if (!token) return;
    let live = true;
    identity
      .passwordPolicy({ token })
      .then((p) => live && setPolicy(p))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [token]);

  useEffect(() => {
    if (view !== "form") heading.current?.focus();
  }, [view]);

  const lengthText = t("console.passwordReset.error.passwordLength", {
    min: policy.minLength,
    max: policy.maxLength,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!token) return setView("invalid");
    const next: { password?: string; confirm?: string } = {};
    const problem = firstPasswordProblem(policy, password);
    if (problem?.id === "not_common") next.password = t("auth.password.common");
    else if (problem) next.password = lengthText;
    if (confirm !== password) next.confirm = t("console.passwordReset.error.mismatch");
    setErrors(next);
    setFormError(null);
    if (next.password || next.confirm) return;
    reset.mutate(
      { token, newPassword: password },
      {
        onSuccess: () => {
          setPassword("");
          setConfirm("");
          setView("done");
        },
        onError: (err) => {
          if (resetLinkExpired(err)) return setView("invalid");
          const c = classify(err);
          setFormError({
            text:
              c.problem === "rate_limited"
                ? t("console.passwordReset.error.rateLimited")
                : c.problem === "network"
                  ? t("auth.error.network")
                  : t("console.passwordReset.error.generic"),
            detail: c.problem === "generic" ? c.detail : null,
          });
        },
      },
    );
  };

  return (
    <AuthFrame>
      {view === "invalid" ? (
        <Card className="space-y-4 p-6">
          <div aria-live="polite" className="space-y-2" role="status">
            <CircleExclamation aria-hidden className="size-7 text-warning" />
            <h1
              ref={heading}
              className="font-display text-2xl font-extrabold uppercase outline-none"
              tabIndex={-1}
            >
              {t("console.passwordReset.invalid.title")}
            </h1>
            <p className="text-sm text-muted">{t("console.passwordReset.invalid.body")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <RouterLink className="button button--primary" to="/forgot-password">
              {t("console.passwordReset.invalid.request")}
            </RouterLink>
            <RouterLink className="button button--secondary" to="/">
              {t("console.passwordReset.backToSignIn")}
            </RouterLink>
          </div>
        </Card>
      ) : view === "done" ? (
        <Card className="space-y-4 p-6 text-center">
          <div aria-live="polite" className="space-y-2" role="status">
            <CircleCheck aria-hidden className="mx-auto size-10 text-success" />
            <h1
              ref={heading}
              className="font-display text-2xl font-extrabold uppercase outline-none"
              tabIndex={-1}
            >
              {t("console.passwordReset.reset.doneTitle")}
            </h1>
            <p className="text-sm text-muted">{t("console.passwordReset.reset.done")}</p>
            <p className="text-sm text-muted">{t("ops.reset.doneSecondFactor")}</p>
          </div>
          <RouterLink className="button button--primary w-full justify-center" to="/">
            {t("console.passwordReset.reset.signIn")}
          </RouterLink>
        </Card>
      ) : (
        <Card className="space-y-4 p-6">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-extrabold uppercase">
              {t("console.passwordReset.reset.title")}
            </h1>
            <p className="text-sm text-muted">
              {t("console.passwordReset.reset.body", {
                min: policy.minLength,
                max: policy.maxLength,
              })}
            </p>
          </div>
          <form noValidate className="space-y-3" onSubmit={submit}>
            <PasswordField
              autoFocus
              autoComplete="new-password"
              errorMessage={errors.password}
              isInvalid={Boolean(errors.password)}
              label={t("console.passwordReset.reset.newPassword")}
              maxLength={policy.maxLength}
              name="new-password"
              value={password}
              visible={visible}
              onChange={(v) => {
                setPassword(v);
                setErrors((x) => ({ ...x, password: undefined }));
              }}
              onVisibleChange={setVisible}
            />
            <PasswordField
              autoComplete="new-password"
              errorMessage={errors.confirm}
              isInvalid={Boolean(errors.confirm)}
              label={t("console.passwordReset.reset.confirmPassword")}
              maxLength={policy.maxLength}
              name="confirm-password"
              showToggle={false}
              value={confirm}
              visible={visible}
              onChange={(v) => {
                setConfirm(v);
                setErrors((x) => ({ ...x, confirm: undefined }));
              }}
            />
            {formError ? (
              <div className="space-y-1 text-sm text-danger" role="alert">
                <p>{formError.text}</p>
                {formError.detail ? (
                  <p className="text-xs" dir="auto">
                    {formError.detail}
                  </p>
                ) : null}
              </div>
            ) : null}
            <Button fullWidth isPending={reset.isPending} type="submit" variant="primary">
              {t("console.passwordReset.reset.submit")}
            </Button>
          </form>
        </Card>
      )}
    </AuthFrame>
  );
}
