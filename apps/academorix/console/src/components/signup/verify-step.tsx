import { useTrack } from "@academorix/analytics/react";
import { isApiError } from "@academorix/api";
import {
  useResendVerification,
  useSignupAvailability,
  useSignupOutbox,
  useSignupStatus,
} from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import { CircleCheck, Envelope } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { PasswordField } from "@/components/password-field/password-field";
import { STRICT } from "@/functions/config.function";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { isNetworkFailure } from "@/functions/network-error.function";
import { turnstileMode, turnstileRefusalCode } from "@/functions/turnstile.function";

import { signupCallbackURL, type PendingSignup } from "./pending";
import { TurnstileField } from "./turnstile-field";

/*
 * Sign-up step 2 — "check your inbox". Resend (rate-limited server-side), and:
 *   · the dev shortcut: the last link "emailed" to this address, from a LOCAL backend's outbox
 *     (`GET /dev/signup-outbox`). A deployed backend answers not_found, so an error hides the
 *     shortcut. The link is Better Auth's absolute URL.
 *   · cross-device: `useSignupStatus` polls the sign-up claim (every 4 s while visible, at once
 *     on focus, for 30 minutes). Once the address is verified anywhere this tab continues:
 *     already signed in (link opened in this browser) → on; password sign-up → signs in with the
 *     password still held in memory (then forgets it); magic link → "continue on the other
 *     device, or email me a sign-in link here" (no password to sign in with, and the claim is
 *     never exchanged for a session).
 *   · "I verified on another device" (password accounts): the manual fallback — sign in here
 *     with the password through the identity client directly — not the console session, which
 *     needs an academy.
 */

type AutoState = "waiting" | "signing_in" | "needs_password" | "magic_elsewhere";

export function VerifyStep({
  pending,
  takePassword,
  onRestart,
  onSignedIn,
}: {
  pending: PendingSignup;
  /**
   * Hands over (and forgets) the password chosen in this tab — memory only; null for a magic
   * link or after a reload.
   */
  takePassword: () => string | null;
  onRestart: () => void;
  onSignedIn: () => void;
}) {
  const { t } = useI18n();
  const auto = useAutoContinue(pending, takePassword, onSignedIn);
  const resend = useResendVerification();
  // The dev outbox exists only on a local backend; a staging / production build never asks for it
  // (a refetch after "Resend" used to clear the 404 and flash the demo panel there).
  const outbox = useSignupOutbox(pending.email, !STRICT);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [otherDevice, setOtherDevice] = useState(false);

  const devLink = outbox.data ?? null;
  const devAvailable = !STRICT && !outbox.isError;

  function openDevLink() {
    void outbox.refetch().then(({ data }) => {
      const url = data?.url;
      if (!url) return;
      if (/^https?:\/\//i.test(url)) window.location.assign(url);
    });
  }

  return (
    <Card className="space-y-5 p-5">
      <div className="space-y-2">
        <Envelope aria-hidden className="size-7 text-accent" />
        <h1 className="type-h3">{t("console.signup.verify.title")}</h1>
        <p>
          {pending.method === "magic_link"
            ? t("console.signup.verify.bodyMagic", { email: `\u2068${pending.email}\u2069` })
            : t("console.signup.verify.body", { email: `\u2068${pending.email}\u2069` })}
        </p>
        <p className="type-small text-muted">{t("console.signup.verify.spam")}</p>
        {pending.claim && auto.state === "waiting" ? (
          <p className="type-small text-muted">{t("console.signup.verify.waiting")}</p>
        ) : null}
      </div>

      <AutoContinueNotice email={pending.email} state={auto.state} />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          isPending={resend.isPending}
          size="sm"
          variant="secondary"
          onPress={() => {
            setResent(false);
            setResendError(null);
            resend
              .mutateAsync({ email: pending.email, callbackURL: signupCallbackURL() })
              .then(() => {
                setResent(true);
                if (!STRICT) void outbox.refetch();
              })
              .catch((e: unknown) =>
                setResendError(
                  isApiError(e, "resource_exhausted")
                    ? t("console.signup.error.rateLimited")
                    : isNetworkFailure(e)
                      ? t("auth.error.network")
                      : isApiError(e)
                        ? e.message
                        : t("console.signup.error.generic"),
                ),
              );
          }}
        >
          {t("console.signup.verify.resend")}
        </Button>
        <Button size="sm" variant="ghost" onPress={onRestart}>
          {t("console.signup.verify.changeEmail")}
        </Button>
      </div>
      {resent ? (
        <p className="type-small text-success" role="status">
          {t("console.signup.verify.resent")}
        </p>
      ) : null}
      {resendError ? (
        <p className="type-small text-danger" role="alert">
          {resendError}
        </p>
      ) : null}

      {devAvailable ? (
        <section
          aria-labelledby="signup-dev-outbox"
          className="space-y-2 rounded-surface border border-dashed border-separator p-3"
        >
          <h2 className="type-label text-muted" id="signup-dev-outbox">
            {t("console.signup.verify.devTitle")}
          </h2>
          <Button
            fullWidth
            isDisabled={!devLink}
            isPending={outbox.isFetching && !devLink}
            variant="secondary"
            onPress={openDevLink}
          >
            {t("console.signup.verify.devOpen")}
          </Button>
          {!outbox.isPending && !devLink ? (
            <p className="type-caption text-muted">{t("console.signup.verify.devNone")}</p>
          ) : null}
        </section>
      ) : null}

      {pending.method === "password" ? (
        otherDevice || auto.state === "needs_password" ? (
          <OtherDevice email={pending.email} onSignedIn={onSignedIn} />
        ) : (
          <Button size="sm" variant="ghost" onPress={() => setOtherDevice(true)}>
            {t("console.signup.verify.otherDevice")}
          </Button>
        )
      ) : null}
    </Card>
  );
}

/**
 * Watches the claim and, once the address is verified (on any device), continues this tab:
 * an existing session (the link was opened in this browser) → on; a password sign-up → sign in
 * with the in-memory password; otherwise say what to do. Runs the continuation once. While the
 * server asks for Turnstile on password sign-in (ACA-2952 wave 2, `passwordCaptcha`) there is no
 * token to sign in with here, so it goes straight to the password form, which renders the check.
 */
function useAutoContinue(
  pending: PendingSignup,
  takePassword: () => string | null,
  onSignedIn: () => void,
): { state: AutoState } {
  const status = useSignupStatus(pending.claim, pending.issuedAt);
  const [state, setState] = useState<AutoState>("waiting");
  const track = useTrack();
  const started = useRef(false);
  const take = useRef(takePassword);
  const done = useRef(onSignedIn);
  useEffect(() => {
    take.current = takePassword;
    done.current = onSignedIn;
  }, [takePassword, onSignedIn]);
  const verified = status.data?.verified === true;
  const passwordAsked = useSignupAvailability().data?.passwordCaptcha === true;
  const asked = useRef(passwordAsked);
  useEffect(() => {
    asked.current = passwordAsked;
  }, [passwordAsked]);

  useEffect(() => {
    if (!verified || started.current) return;
    started.current = true;
    track("funnel_step", { step: "email_verified", surface: "console" });
    let live = true;
    void (async () => {
      setState("signing_in");
      if (await identity.session().catch(() => null)) return live && done.current();
      if (pending.method === "magic_link") return live && setState("magic_elsewhere");
      const pw = take.current();
      if (!pw || asked.current) return live && setState("needs_password");
      try {
        const outcome = await identity.signInPassword({ email: pending.email, password: pw });
        if (!live) return;
        if (outcome.status === "signed_in") done.current();
        else setState("needs_password");
      } catch {
        if (live) setState("needs_password");
      }
    })();
    return () => {
      live = false;
    };
  }, [verified, pending.email, pending.method, track]);

  return { state };
}

/**
 * What the cross-device check found (nothing while still waiting). A password is kept only when
 * the link is opened in the browser that signed up (ACA-2430), so "needs_password" offers the same
 * way on as a magic-link sign-up: a sign-in link by email (or a password reset from sign-in).
 */
function AutoContinueNotice({ state, email }: { state: AutoState; email: string }) {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [failedText, setFailedText] = useState<string | null>(null);
  // Cloudflare Turnstile on the sign-in link (ACA-2430): rendered only when the server asks.
  const captcha = turnstileMode(useSignupAvailability().data?.captcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  if (state === "waiting") return null;
  if (state === "signing_in")
    return (
      <p aria-live="polite" className="type-small flex items-center gap-2" role="status">
        <Spinner aria-hidden size="sm" />
        {t("console.signup.verify.autoContinuing")}
      </p>
    );
  const requestLink = () => {
    if (captcha === "unconfigured") return setFailedText(t("console.turnstile.unconfigured"));
    if (captcha === "on" && !turnstileToken) return setFailedText(t("console.turnstile.required"));
    setBusy(true);
    setFailed(false);
    setFailedText(null);
    identity
      .requestMagicLink({
        email,
        callbackURL: signupCallbackURL(),
        ...(captcha === "on" && turnstileToken ? { turnstileToken } : {}),
      })
      .then(() => setSent(true))
      .catch((e: unknown) => {
        setFailed(true);
        const refused = isIdentityError(e) ? turnstileRefusalCode(e.detail) : null;
        if (refused)
          setFailedText(t.dynamic(`error.code.${refused}`, t("console.signup.error.generic")));
      })
      .finally(() => {
        setBusy(false);
        // A token is single use.
        if (captcha === "on") setTurnstileReset((n) => n + 1);
      });
  };
  return (
    <div className="space-y-3">
      <div aria-live="polite" className="space-y-3" role="status">
        <p className="type-small flex items-start gap-2 text-success">
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
          {state === "needs_password"
            ? t("console.signup.verify.autoSignInFailed")
            : t("console.signup.verify.magicElsewhere")}
        </p>
        {sent ? (
          <p className="type-small text-success">{t("console.signup.verify.signInLinkSent")}</p>
        ) : null}
      </div>
      {sent ? null : (
        <>
          <TurnstileField
            action="magic-link"
            mode={captcha}
            resetKey={turnstileReset}
            onToken={setTurnstileToken}
          />
          <Button isPending={busy} size="sm" variant="secondary" onPress={requestLink}>
            <Envelope aria-hidden className="size-4" />
            {t("console.signup.verify.emailSignInLink")}
          </Button>
        </>
      )}
      {failed || failedText ? (
        <p className="type-small text-danger" role="alert">
          {failedText ?? t("console.signup.error.generic")}
        </p>
      ) : null}
    </div>
  );
}

/** Verified on another device: sign in here with the password (identity client, not the console). */
function OtherDevice({ email, onSignedIn }: { email: string; onSignedIn: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cloudflare Turnstile on password sign-in (ACA-2952 wave 2): rendered only when the server asks.
  const captcha = turnstileMode(useSignupAvailability().data?.passwordCaptcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return setError(t("console.signup.error.passwordEmpty"));
    if (captcha === "unconfigured") return setError(t("console.turnstile.unconfigured"));
    if (captcha === "on" && !turnstileToken) return setError(t("console.turnstile.required"));
    setBusy(true);
    setError(null);
    try {
      const outcome = await identity.signInPassword({
        email,
        password,
        ...(captcha === "on" && turnstileToken ? { turnstileToken } : {}),
      });
      if (outcome.status === "signed_in") onSignedIn();
      else setError(t("console.signup.error.generic"));
    } catch (err) {
      const refused = isIdentityError(err) ? turnstileRefusalCode(err.detail) : null;
      setError(
        refused
          ? t.dynamic(`error.code.${refused}`, t("console.signup.error.generic"))
          : isIdentityError(err, "invalid_credentials")
            ? t("console.signup.verify.wrongPassword")
            : isIdentityError(err, "rate_limited")
              ? t("console.signup.error.rateLimited")
              : isNetworkFailure(err)
                ? t("auth.error.network")
                : isIdentityError(err)
                  ? err.message
                  : t("console.signup.error.generic"),
      );
    } finally {
      setBusy(false);
      // A token is single use: ask the widget for a new one (a no-op while it is off).
      if (captcha === "on") setTurnstileReset((n) => n + 1);
    }
  }

  return (
    <form
      noValidate
      className="space-y-3 border-t border-separator pt-4"
      onSubmit={(e) => void submit(e)}
    >
      <p className="type-small text-muted">{t("console.signup.verify.otherDeviceHint")}</p>
      <PasswordField
        autoComplete="current-password"
        errorMessage={error}
        isInvalid={Boolean(error)}
        label={t("console.signup.password")}
        name="password"
        value={password}
        onChange={(v) => {
          setPassword(v);
          setError(null);
        }}
      />
      <TurnstileField
        action="password-sign-in"
        mode={captcha}
        resetKey={turnstileReset}
        onToken={setTurnstileToken}
      />
      <Button fullWidth isPending={busy} type="submit">
        {t("console.signup.verify.signInContinue")}
      </Button>
    </form>
  );
}
