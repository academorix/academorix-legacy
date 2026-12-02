import { useTrack } from "@academorix/analytics/react";
import { isApiError, stableErrorCode } from "@academorix/api";
import { effectivePasswordPolicy, firstPasswordProblem } from "@academorix/identity";
import { useRegisterAccount, useSignupAvailability } from "@academorix/api/react";
import { Envelope, Key } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState, type FormEvent } from "react";
import { Link as RouterLink } from "react-router";

import { authErrors } from "@/components/auth/field-errors";
import { PolicyChecklist } from "@/components/auth/policy-checklist";
import { PasswordField } from "@/components/password-field/password-field";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useTn } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { landingUrl } from "@/functions/landing.function";
import { turnstileMode, turnstileRefusalCode } from "@/functions/turnstile.function";

import { signupCallbackURL, type PendingSignup } from "./pending";
import { TurnstileField } from "./turnstile-field";
import { Notice } from "@/components/platform";

/*
 * Sign-up step 1 — the account: first/last name, work email, and a password (the Platform
 * Minimum, spec 044: 8+ characters, not a common password, not in a known breach — a live
 * checklist) or "email me a link" (passwordless: the link verifies and signs in at once).
 * The server repeats every check and answers the same for an address that already exists.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A new account has no academy yet: the Platform Minimum applies. */
const POLICY = effectivePasswordPolicy();
export const PASSWORD_MIN = POLICY.minLength;

type Field = "firstName" | "lastName" | "email" | "password";

export function AccountStep({
  onRegistered,
}: {
  /**
   * `password` is null for a magic-link sign-up. The caller keeps it in memory only (to sign
   * this tab in once the address is verified elsewhere) — never storage, a URL or a log.
   */
  onRegistered: (p: PendingSignup, password: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const tn = useTn();
  const register = useRegisterAccount();
  const session = useConsoleSession();
  const track = useTrack();
  // Cloudflare Turnstile (ACA-2430): rendered only when the server asks for it.
  const captcha = turnstileMode(useSignupAvailability().data?.captcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [magicLink, setMagicLink] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverField, setServerField] = useState<Partial<Record<Field, string>>>({});

  const passwordProblem = firstPasswordProblem(POLICY, password);
  const errors: Partial<Record<Field, string>> = {
    ...(firstName.trim() ? {} : { firstName: t("console.signup.error.firstName") }),
    ...(lastName.trim() ? {} : { lastName: t("console.signup.error.lastName") }),
    ...(EMAIL.test(email.trim()) ? {} : { email: t("console.signup.error.email") }),
    ...(magicLink || !passwordProblem
      ? {}
      : {
          password:
            passwordProblem.id === "not_common"
              ? t("auth.password.common")
              : t("console.signup.error.password", { min: PASSWORD_MIN }),
        }),
    ...serverField,
  };
  const show = (f: Field) => (submitted ? errors[f] : serverField[f]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (Object.keys(errors).length) return;
    if (captcha === "unconfigured") return setServerError(t("console.turnstile.unconfigured"));
    if (captcha === "on" && !turnstileToken) return setServerError(t("console.turnstile.required"));
    // Sign-up starts a new session: drop any other account signed in on this browser first.
    if (await identity.session().catch(() => null)) await session.signOut().catch(() => undefined);
    try {
      const r = await register.mutateAsync({
        email: email.trim(),
        password: magicLink ? null : password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        locale: locale === "ar" ? "ar" : "en",
        callbackURL: signupCallbackURL(),
        ...(captcha === "on" && turnstileToken ? { turnstileToken } : {}),
      });
      track("funnel_step", { step: "sign_up", surface: "console" });
      onRegistered(
        { email: r.email, method: r.method, claim: r.claim, issuedAt: Date.now() },
        magicLink ? null : password,
      );
      setPassword("");
    } catch (err) {
      // The check was refused (or Cloudflare was unreachable): say so in the person's language, and
      // ask the widget for a new token (a token is single use).
      const refusal = turnstileRefusalCode(stableErrorCode(err));
      if (refusal) {
        setServerError(t.dynamic(`error.code.${refusal}`, t("console.signup.error.generic")));
        setTurnstileReset((n) => n + 1);
        return;
      }
      // Server codes → the field they are about, in the person's language (field-errors.ts).
      const mapped = authErrors(err, "signUp");
      const byField: Partial<Record<Field, string>> = {};
      for (const f of ["firstName", "lastName", "email", "password"] as const) {
        const key = mapped.fields[f];
        if (key) byField[f] = t.dynamic(key, key);
      }
      setServerField(byField);
      setServerError(
        Object.keys(byField).length
          ? null
          : isApiError(err, "resource_exhausted")
            ? t("console.signup.error.rateLimited")
            : mapped.form && mapped.form !== "auth.signIn.error.generic"
              ? t.dynamic(mapped.form, mapped.form)
              : t("console.signup.error.generic"),
      );
      if (captcha === "on") setTurnstileReset((n) => n + 1);
    }
  }

  const clearServer = (f: Field) => {
    setServerError(null);
    if (serverField[f]) setServerField(({ [f]: _drop, ...rest }) => rest);
  };
  const legalPrefix = locale === "ar" ? "/ar" : "";

  return (
    <Card className="space-y-5 p-5">
      <div className="space-y-1">
        <h1 className="type-title text-[28px] leading-none italic">{t("console.signup.title")}</h1>
        <p className="type-small text-muted">{t("console.signup.subtitle")}</p>
      </div>

      <form noValidate className="space-y-4" onSubmit={(e) => void submit(e)}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            fullWidth
            isInvalid={Boolean(show("firstName"))}
            isRequired
            name="firstName"
            value={firstName}
            onChange={(v) => {
              setFirstName(v);
              clearServer("firstName");
            }}
          >
            <Label>{t("console.signup.firstName")}</Label>
            <Input autoComplete="given-name" />
            <FieldError>{show("firstName")}</FieldError>
          </TextField>
          <TextField
            fullWidth
            isInvalid={Boolean(show("lastName"))}
            isRequired
            name="lastName"
            value={lastName}
            onChange={(v) => {
              setLastName(v);
              clearServer("lastName");
            }}
          >
            <Label>{t("console.signup.lastName")}</Label>
            <Input autoComplete="family-name" />
            <FieldError>{show("lastName")}</FieldError>
          </TextField>
        </div>
        <TextField
          fullWidth
          isInvalid={Boolean(show("email"))}
          isRequired
          name="email"
          type="email"
          value={email}
          onChange={(v) => {
            setEmail(v);
            clearServer("email");
          }}
        >
          <Label>{t("console.signup.email")}</Label>
          <Input autoComplete="email" dir="ltr" />
          <FieldError>{show("email")}</FieldError>
        </TextField>

        {magicLink ? (
          <Notice icon={Envelope} kind="info">
            {t("console.signup.magicLinkNote")}
          </Notice>
        ) : (
          <PasswordField
            isRequired
            autoComplete="new-password"
            errorMessage={show("password")}
            isInvalid={Boolean(show("password"))}
            label={t("console.signup.password")}
            maxLength={128}
            name="password"
            value={password}
            onChange={(v) => {
              setPassword(v);
              clearServer("password");
            }}
          />
        )}
        {magicLink ? null : <PolicyChecklist password={password} policy={POLICY} />}
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            setMagicLink((m) => !m);
            clearServer("password");
          }}
        >
          {magicLink ? (
            <Key aria-hidden className="size-4" />
          ) : (
            <Envelope aria-hidden className="size-4" />
          )}
          {magicLink ? t("console.signup.usePassword") : t("console.signup.useMagicLink")}
        </Button>

        <TurnstileField
          action="signup"
          mode={captcha}
          resetKey={turnstileReset}
          onToken={setTurnstileToken}
        />

        {serverError ? (
          <Notice kind="danger" role="alert">
            {serverError}
          </Notice>
        ) : null}

        <Button fullWidth isPending={register.isPending} type="submit">
          {t("console.signup.createAccount")}
        </Button>
        <p className="type-caption text-muted">
          {tn("console.signup.terms")}{" "}
          <a
            className="underline underline-offset-2"
            href={landingUrl(`${legalPrefix}/legal/terms`)}
            rel="noopener"
            target="_blank"
          >
            {t("console.signup.termsLink")}
          </a>
          {" · "}
          <a
            className="underline underline-offset-2"
            href={landingUrl(`${legalPrefix}/legal/privacy`)}
            rel="noopener"
            target="_blank"
          >
            {t("console.signup.privacyLink")}
          </a>
        </p>
      </form>

      <p className="type-small border-t border-separator pt-4 text-center text-muted">
        {t("console.signup.haveAccount")}{" "}
        <RouterLink
          className="font-semibold text-link underline-offset-4 hover:underline"
          to="/sign-in"
        >
          {t("console.signup.signIn")}
        </RouterLink>
      </p>
    </Card>
  );
}
