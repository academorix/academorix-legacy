import type { SocialProvider } from "@academorix/identity";
import { Envelope, Fingerprint, Smartphone } from "@gravity-ui/icons";
import { Button, Link } from "@heroui/react";
import type { ReactNode } from "react";

import { AppleMark, GoogleMark } from "@/components/auth/social-icons";
import { UaePassButton } from "@/components/auth/uae-pass-button";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { PasswordField } from "@/components/password-field/password-field";
import { Notice } from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";
import type { Workspace } from "@/functions/workspace-directory.function";

import type { Chosen, MethodPlan } from "./model";
import { OrDivider, StepCard } from "./parts";

/*
 * Step 2: what this account can use. "Email me a link and a code" leads when the server offers it
 * (the one accent button); the password is a normal option and stays one (owner, 16 Nov); then a
 * passkey, Google and Apple where configured, and UAE PASS only where it is switched on. Without
 * the emailed link the password button is the accent one. A realm that allows no password
 * (an organization's policy, ADR 0056) shows none.
 */
export function MethodStep({
  chosen,
  plan,
  password,
  onPassword,
  error,
  onError,
  busy,
  appOnly,
  onBack,
  onCode,
  onSubmitPassword,
  onPasskey,
  onSocial,
  turnstile,
  passwordTurnstile,
}: {
  chosen: Chosen<Workspace>;
  plan: MethodPlan;
  password: string;
  onPassword: (value: string) => void;
  error: string | null;
  onError: (message: string) => void;
  busy: string | null;
  /** First name of an account that holds no console role, known only after it signed in. */
  appOnly: string | null;
  onBack: () => void;
  onCode: () => void;
  onSubmitPassword: () => void;
  onPasskey: () => void;
  onSocial: (provider: SocialProvider) => void;
  /** The Turnstile check for the sign-in link (ACA-2170), when the server asks for one. */
  turnstile?: ReactNode;
  /** The Turnstile check for password sign-in (ACA-2952 wave 2), when the server asks for one. */
  passwordTurnstile?: ReactNode;
}) {
  const t = useT();
  const tn = useTn();
  const w = chosen.workspace;
  const accent = plan.primary === "password";
  const others = plan.passkey || plan.providers.length > 0;
  return (
    <StepCard testId="sign-in-method" onBack={onBack}>
      {w ? (
        <div className="flex min-w-0 items-center gap-3">
          <WorkspaceLogo size={36} workspace={w} />
          <div className="min-w-0">
            <h2 className="truncate font-semibold">{w.name}</h2>
            <p className="type-small truncate text-muted">
              <span dir="ltr">{chosen.email}</span> ·{" "}
              {t.dynamic(`console.shell.role.${w.role}`, w.role)}
            </p>
          </div>
        </div>
      ) : (
        <div className="min-w-0">
          <h2 className="type-h3">{t("auth.signIn.heading")}</h2>
          <p className="type-small truncate text-muted" dir="ltr">
            {chosen.email}
          </p>
        </div>
      )}

      {appOnly ? (
        <Notice
          icon={Smartphone}
          kind="info"
          title={t("auth.signIn.appOnlyTitle", { name: appOnly })}
        >
          {t("auth.signIn.appOnlyBody")}
        </Notice>
      ) : null}

      {plan.code ? (
        <>
          {turnstile}
          <Button fullWidth isPending={busy === "code"} onPress={onCode}>
            <Envelope aria-hidden className="size-4" />
            {t("console.signIn.codeLink")}
          </Button>
          {plan.password ? <OrDivider /> : null}
        </>
      ) : null}

      {plan.password ? (
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!password) return onError(t("auth.signIn.error.password"));
            onSubmitPassword();
          }}
        >
          <PasswordField
            autoComplete="current-password"
            autoFocus={!plan.code}
            errorMessage={error}
            isInvalid={Boolean(error)}
            label={t("auth.signIn.password")}
            name="password"
            value={password}
            onChange={onPassword}
          />
          {/* The email travels in router state, never in the URL. */}
          <p className="text-end">
            <Link
              className="type-small"
              href="/forgot-password"
              routerOptions={{ state: { email: chosen.email } }}
            >
              {t("console.passwordReset.forgotLink")}
            </Link>
          </p>
          {passwordTurnstile}
          <Button
            fullWidth
            isPending={busy === "password"}
            type="submit"
            variant={accent ? "primary" : "secondary"}
          >
            {t("auth.signIn.submit")}
          </Button>
        </form>
      ) : null}

      {!plan.password && error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {others ? (
        <>
          {plan.code || plan.password ? <OrDivider /> : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {plan.passkey ? (
              <Button
                fullWidth
                isPending={busy === "passkey"}
                variant="secondary"
                onPress={onPasskey}
              >
                <Fingerprint aria-hidden className="size-4" />
                {t("auth.signIn.passkey")}
              </Button>
            ) : null}
            {plan.providers.map((p) =>
              p === "uaepass" ? (
                <div className="space-y-1" key={p}>
                  <UaePassButton isPending={busy === p} onPress={() => onSocial(p)} />
                  <p className="type-caption text-muted">{tn("identity.uaePass.consent")}</p>
                </div>
              ) : (
                <Button
                  fullWidth
                  key={p}
                  isPending={busy === p}
                  variant="secondary"
                  onPress={() => onSocial(p)}
                >
                  {p === "google" ? (
                    <GoogleMark className="size-4" />
                  ) : (
                    <AppleMark className="size-4" />
                  )}
                  {t(p === "google" ? "auth.signIn.google" : "auth.signIn.apple")}
                </Button>
              ),
            )}
          </div>
        </>
      ) : null}
    </StepCard>
  );
}
