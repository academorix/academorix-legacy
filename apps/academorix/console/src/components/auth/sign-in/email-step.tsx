import { Envelope, Fingerprint, ShieldExclamation } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, Link, TextField } from "@heroui/react";
import type { ReactNode, RefObject } from "react";
import { Link as RouterLink } from "react-router";

import { AppleMark, GoogleMark } from "@/components/auth/social-icons";
import { ExternalLink, Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";
import { desktopDownloadUrl } from "@/functions/landing.function";

import { OrDivider } from "./parts";

/*
 * Step 1: the email, and one accent button. The answer to it never says whether an account exists
 * (the route moves every address on to the next step). With the quick methods on (`earlyAccess`)
 * Google, Apple and a passkey sit above the field.
 */
export function EmailStep({
  email,
  onEmail,
  error,
  notice = null,
  busy,
  inputRef,
  onSubmit,
  quick,
  showGoogle,
  showApple,
  onSocial,
  onPasskey,
  noAccount,
  signupClosed,
  uaePassUpgrade,
  onFind,
  onHelp,
  showPasskey = true,
  showFind = true,
  showSignUp = true,
  continueHint = null,
  passkeyHint = null,
  footer,
}: {
  email: string;
  onEmail: (value: string) => void;
  error: string | null;
  /** One neutral line under the field (a passkey that was not used): muted, never red (ui.md 5g.8). */
  notice?: string | null;
  busy: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onSubmit: () => void;
  quick: boolean;
  showGoogle: boolean;
  showApple: boolean;
  onSocial: (provider: "google" | "apple") => void;
  onPasskey: () => void;
  /** A social sign-in found no account (with sign-up closed: an invitation is needed). */
  noAccount: boolean;
  signupClosed: boolean;
  uaePassUpgrade: boolean;
  onFind: () => void;
  /** "Can't sign in?" (board AuthRecovery). */
  onHelp: () => void;
  /** The realm allows a passkey (ADR 0056; every academy does). */
  showPasskey?: boolean;
  /** "Find your academy": the platform and academies, never an organization's own page. */
  showFind?: boolean;
  /** "Start an academy": not on an organization's or an authority's page. */
  showSignUp?: boolean;
  /** One muted line under "Continue" (an organization: its single sign-on comes next). */
  continueHint?: string | null;
  /** One muted line under the passkey button, wherever it sits (an organization: whom it is for). */
  passkeyHint?: string | null;
  /** Local development: the Dev tools button. Nothing in a production build. */
  footer?: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <Card className="p-5">
        {noAccount ? (
          <Notice
            className="mb-4"
            data-testid="social-no-account"
            icon={Envelope}
            kind="info"
            role="alert"
          >
            {signupClosed ? (
              <>
                <span className="font-semibold">{t("auth.signIn.inviteOnlyTitle")}</span>{" "}
                {t("auth.signIn.inviteOnlyBody")}
              </>
            ) : (
              t("auth.signIn.error.socialNoAccount")
            )}
          </Notice>
        ) : null}
        {quick ? (
          <>
            <div className="space-y-2" data-testid="quick-sign-in">
              {showGoogle ? (
                <Button
                  fullWidth
                  isPending={busy === "google"}
                  variant="secondary"
                  onPress={() => onSocial("google")}
                >
                  <GoogleMark className="size-4" />
                  {t("auth.signIn.google")}
                </Button>
              ) : null}
              {showApple ? (
                <Button
                  fullWidth
                  isPending={busy === "apple"}
                  variant="secondary"
                  onPress={() => onSocial("apple")}
                >
                  <AppleMark className="size-4" />
                  {t("auth.signIn.apple")}
                </Button>
              ) : null}
              {showPasskey ? (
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
              {showPasskey && passkeyHint ? (
                <p className="type-small text-muted">{passkeyHint}</p>
              ) : null}
            </div>
            <OrDivider className="my-4" />
          </>
        ) : null}
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <TextField
            fullWidth
            isInvalid={Boolean(error)}
            isRequired
            name="email"
            type="email"
            value={email}
            onChange={onEmail}
          >
            <Label>{t("auth.signIn.email")}</Label>
            <Input
              ref={inputRef}
              autoComplete="username webauthn"
              dir="ltr"
              placeholder="you@academy.com" /* i18n-ignore: example address */
            />
            <FieldError>{error}</FieldError>
          </TextField>
          {notice && !error ? (
            <p className="type-small text-muted" data-testid="sign-in-notice" role="status">
              {notice}
            </p>
          ) : null}
          <Button fullWidth isPending={busy === "identify"} type="submit">
            {t("auth.signIn.continue")}
          </Button>
          {continueHint ? <p className="type-small text-muted">{continueHint}</p> : null}
        </form>
        {!quick && showPasskey ? (
          <Button
            fullWidth
            className="mt-3"
            isPending={busy === "passkey"}
            variant="secondary"
            onPress={onPasskey}
          >
            <Fingerprint aria-hidden className="size-4" />
            {t("auth.signIn.passkey")}
          </Button>
        ) : null}
        {!quick && showPasskey && passkeyHint ? (
          <p className="mt-2 type-small text-muted">{passkeyHint}</p>
        ) : null}
        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          {showFind ? (
            <Link className="type-small" onPress={onFind}>
              {t("auth.signIn.findAcademy")}
            </Link>
          ) : null}
          <Link className="type-small" onPress={onHelp}>
            {t("auth.realm.help.link")}
          </Link>
          {/* The desktop app's own window never shows this page's methods (sign-in.tsx). */}
          <ExternalLink className="type-small" href={desktopDownloadUrl()}>
            {t("auth.signIn.desktopApp")}
          </ExternalLink>
        </p>

        {uaePassUpgrade ? (
          <Notice
            className="mt-4"
            icon={ShieldExclamation}
            kind="warning"
            title={t("identity.uaePass.sop1.title")}
          >
            {t("identity.uaePass.sop1.body")}
          </Notice>
        ) : null}
      </Card>

      {showSignUp ? (
        <p className="type-small text-center text-muted">
          {t("auth.signIn.noAccount")}{" "}
          <RouterLink
            className="font-semibold text-link underline-offset-4 hover:underline"
            to="/sign-up"
          >
            {t("auth.signIn.createAcademy")}
          </RouterLink>
        </p>
      ) : null}
      {footer}
    </>
  );
}
