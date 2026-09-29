import { isApiError } from "@academorix/api";
import { useResendVerification, useSignupOutbox } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import { Envelope } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import { useI18n } from "@/lib/i18n";
import { identity, identityIsLive } from "@/lib/identity";

import { signupCallbackURL, type PendingSignup } from "./pending";

/*
 * Sign-up step 2 — "check your inbox". Resend (rate-limited server-side), and:
 *   · the dev shortcut: the last link "emailed" to this address, from the fixture's outbox or
 *     a LOCAL backend's (`GET /dev/signup-outbox`). A deployed backend answers not_found, so
 *     an error hides the shortcut. Fixture links are console-relative (`/sign-up?verify=…`,
 *     navigated inside the SPA); a local backend's is Better Auth's absolute URL.
 *   · "I verified on another device" (http, password accounts): sign in here with the password
 *     through the identity client directly — not the console session, which needs an academy.
 */

export function VerifyStep({
  pending,
  onRestart,
  onSignedIn,
}: {
  pending: PendingSignup;
  onRestart: () => void;
  onSignedIn: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const resend = useResendVerification();
  const outbox = useSignupOutbox(pending.email);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [otherDevice, setOtherDevice] = useState(false);

  const devLink = outbox.data ?? null;
  const devAvailable = !outbox.isError;

  function openDevLink() {
    void outbox.refetch().then(({ data }) => {
      const url = data?.url;
      if (!url) return;
      if (/^https?:\/\//i.test(url)) window.location.assign(url);
      else void navigate(url);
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
      </div>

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
                void outbox.refetch();
              })
              .catch((e: unknown) =>
                setResendError(
                  isApiError(e, "resource_exhausted")
                    ? t("console.signup.error.rateLimited")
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
          className="space-y-2 rounded-md border border-dashed border-separator p-3"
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

      {identityIsLive && pending.method === "password" ? (
        otherDevice ? (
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

/** Verified on another device: sign in here with the password (identity client, not the console). */
function OtherDevice({ email, onSignedIn }: { email: string; onSignedIn: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return setError(t("console.signup.error.passwordEmpty"));
    setBusy(true);
    setError(null);
    try {
      const outcome = await identity.signInPassword({ email, password });
      if (outcome.status === "signed_in") onSignedIn();
      else setError(t("console.signup.error.generic"));
    } catch (err) {
      setError(
        isIdentityError(err, "invalid_credentials")
          ? t("console.signup.verify.wrongPassword")
          : isIdentityError(err, "rate_limited")
            ? t("console.signup.error.rateLimited")
            : isIdentityError(err)
              ? err.message
              : t("console.signup.error.generic"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="space-y-3 border-t border-separator pt-4"
      onSubmit={(e) => void submit(e)}
    >
      <p className="type-small text-muted">{t("console.signup.verify.otherDeviceHint")}</p>
      <TextField
        fullWidth
        isInvalid={Boolean(error)}
        name="password"
        type="password"
        value={password}
        onChange={(v) => {
          setPassword(v);
          setError(null);
        }}
      >
        <Label>{t("console.signup.password")}</Label>
        <Input autoComplete="current-password" dir="ltr" />
        <FieldError>{error}</FieldError>
      </TextField>
      <Button fullWidth isPending={busy} type="submit">
        {t("console.signup.verify.signInContinue")}
      </Button>
    </form>
  );
}
