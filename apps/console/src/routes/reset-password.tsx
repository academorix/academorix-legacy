import { isApiError } from "@academorix/api";
import { useResetPassword } from "@academorix/api/react";
import { CircleCheck, CircleExclamation, Eye, EyeSlash } from "@gravity-ui/icons";
import { Button, Card, FieldError, InputGroup, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router";

import { SignupShell } from "@/components/signup/signup-shell";
import { useI18n } from "@/lib/i18n";

/*
 * /reset-password (public): the page the reset email links to — `?token=…`, or
 * `?error=INVALID_TOKEN` when Better Auth already refused the link. The token is read once
 * into state and then dropped from the address bar, so it doesn't linger in history or get
 * copied along with the URL. New password (12–128) + confirmation → `resetPassword`; the
 * server signs the account's other sessions out. A spent or expired token shows the
 * "invalid link" state with a way to request a new one.
 */

const MIN = 12;
const MAX = 128;

type View = "form" | "invalid" | "done";
type Field = "password" | "confirm";

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reset = useResetPassword();

  // Read once: the URL is cleaned right after (below), the token stays in memory only.
  const [token] = useState(() => {
    const value = params.get("token");
    return value && params.get("error") === null ? value : null;
  });
  const [view, setView] = useState<View>(token ? "form" : "invalid");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (params.has("token") || params.has("error"))
      void navigate("/reset-password", { replace: true });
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
    if (password.length < MIN || password.length > MAX) next.password = lengthError;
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
          if (isApiError(err, "invalid_argument")) {
            const message = err.message.toLowerCase();
            if (message.includes("invalid or has expired")) return setView("invalid");
            if (message.includes("characters")) return setErrors({ password: lengthError });
            if (message.includes("stronger"))
              return setErrors({ password: t("console.passwordReset.error.weak") });
          }
          setFormError(
            isApiError(err, "resource_exhausted")
              ? t("console.passwordReset.error.rateLimited")
              : t("console.passwordReset.error.generic"),
          );
        },
      },
    );
  };

  const toggle = (
    <Button
      isIconOnly
      aria-label={t(
        visible ? "console.passwordReset.reset.hide" : "console.passwordReset.reset.show",
      )}
      aria-pressed={visible}
      size="sm"
      variant="ghost"
      onPress={() => setVisible((v) => !v)}
    >
      {visible ? (
        <EyeSlash aria-hidden className="size-4" />
      ) : (
        <Eye aria-hidden className="size-4" />
      )}
    </Button>
  );

  return (
    <SignupShell docTitle={t("console.passwordReset.docTitle")}>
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
            <TextField
              fullWidth
              isInvalid={Boolean(errors.password)}
              isRequired
              name="new-password"
              type={visible ? "text" : "password"}
              value={password}
              onChange={(v) => {
                setPassword(v);
                setErrors((e) => ({ ...e, password: undefined }));
              }}
            >
              <Label>{t("console.passwordReset.reset.newPassword")}</Label>
              <InputGroup fullWidth>
                <InputGroup.Input autoFocus autoComplete="new-password" dir="ltr" maxLength={MAX} />
                <InputGroup.Suffix>{toggle}</InputGroup.Suffix>
              </InputGroup>
              <FieldError>{errors.password}</FieldError>
            </TextField>
            <TextField
              fullWidth
              isInvalid={Boolean(errors.confirm)}
              isRequired
              name="confirm-password"
              type={visible ? "text" : "password"}
              value={confirm}
              onChange={(v) => {
                setConfirm(v);
                setErrors((e) => ({ ...e, confirm: undefined }));
              }}
            >
              <Label>{t("console.passwordReset.reset.confirmPassword")}</Label>
              <InputGroup fullWidth>
                <InputGroup.Input autoComplete="new-password" dir="ltr" maxLength={MAX} />
              </InputGroup>
              <FieldError>{errors.confirm}</FieldError>
            </TextField>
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
