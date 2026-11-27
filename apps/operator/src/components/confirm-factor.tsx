import { isApiError } from "@academorix/api";
import { useConfirmSecondFactor } from "@academorix/api/react";
import { isIdentityError, passkeyErrorName } from "@academorix/identity";
import { Fingerprint } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { CodeField } from "@/components/code-field";
import { FactorTile } from "@/components/factor-tile";
import { identity } from "@/lib/backend";
import {
  autoPasskeyFallback,
  confirmCodeReady,
  currentSessionHandle,
  retirePrevious,
} from "@/lib/confirm";
import { passkeysSupported } from "@/lib/enrol";
import { useT } from "@/lib/i18n";
import { cleanCode } from "@/lib/sign-in";
import { createSubmitGuard } from "@/lib/submit-guard";

/*
 * "Confirm it's you": the account already has a passkey and / or an authenticator app, so the
 * operator proves one in place instead of setting up another. The server decides: a code goes to
 * `POST /identity/me/step-up`, which verifies it and upgrades this session; a passkey is one real
 * WebAuthn assertion (Better Auth's `/passkey/verify-authentication` checks it against the stored
 * key, and the session it makes records the factor). The options list only this account's
 * passkeys, so the BROWSER offers only those; the server's check signs in whoever owns the passkey
 * used, so the list is a convenience, not a control. On success the queries are refetched and the
 * gate opens, with no sign-out.
 *
 * With a passkey the browser's prompt opens by itself when this shows (ACA-2432). A browser that
 * wants a click first (or a prompt that was closed) leaves the passkey button, with no spinner and
 * no line; where the account has an authenticator its code field is there too. One submit at a
 * time (a code field submits on its last digit and on Enter). Nothing typed is stored or logged.
 */

type Busy = "passkey" | "code" | null;

export function ConfirmFactor({
  passkey,
  totp,
  title,
  body,
  autoPasskey = true,
  onConfirmed,
}: {
  passkey: boolean;
  totp: boolean;
  /** The heading and line above the factors (default: the gate's "Confirm it's you"). */
  title?: string;
  body?: string;
  /** Open the passkey prompt as soon as this shows (default). */
  autoPasskey?: boolean;
  /** Called once the server accepted the factor (the step-up dialog answers its request here). */
  onConfirmed?: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const stepUp = useConfirmSecondFactor();
  const [kind, setKind] = useState<"totp" | "backup">("totp");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const guard = useRef(createSubmitGuard());
  const autoStarted = useRef(false);

  const canPasskey =
    passkey &&
    passkeysSupported({
      hasWebAuthn: typeof window.PublicKeyCredential !== "undefined",
      isSecureContext: window.isSecureContext,
    });

  const done = async () => {
    onConfirmed?.();
    await qc.invalidateQueries();
  };

  // The session this page has now, read before any prompt (never in between a click and the
  // prompt: a browser may want the click to be the last thing before it). A passkey assertion
  // signs the page in again; the earlier session is then ended (`retirePrevious`).
  const previousSession = useRef<Promise<string | null> | null>(null);
  useEffect(() => {
    if (!passkey || previousSession.current) return;
    previousSession.current = identity
      .listSessions()
      .then(currentSessionHandle)
      .catch(() => null);
  }, [passkey]);

  /** One assertion with a passkey; `auto`: the prompt that opened by itself (fails quietly). */
  const confirmWithPasskey = (auto: boolean) =>
    guard.current.run(async () => {
      setBusy("passkey");
      setError(null);
      try {
        const outcome = await identity.signInPasskey();
        if (outcome.status === "signed_in") {
          // Read before the prompt, so it is never the session the assertion just made.
          await retirePrevious((await previousSession.current) ?? null, null, (handle) =>
            identity.revokeSession(handle),
          );
          await done();
        } else setError(t("auth.signIn.error.generic"));
      } catch (e) {
        if (auto) {
          if (autoPasskeyFallback(e) === "network") setError(t("auth.error.network"));
        } else if (isIdentityError(e, "network")) setError(t("auth.error.network"));
        else if (isIdentityError(e, "cancelled"))
          setError(
            t(totp ? "ops.confirm.passkeyCancelledCode" : "auth.signIn.error.passkeyCancelled"),
          );
        else {
          const key = `auth.passkey.error.${passkeyErrorName(e)}`;
          setError(t.dynamic(key, key));
        }
      } finally {
        setBusy(null);
      }
    });

  // The prompt opens by itself, once (React's development double effect included).
  useEffect(() => {
    if (!autoPasskey || !canPasskey || autoStarted.current) return;
    autoStarted.current = true;
    void confirmWithPasskey(true);
    // Once per mount: the factors do not change while this shows.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- once per mount on purpose: re-running would open the passkey prompt again (step-up: logic left as it is)
  }, []);

  const confirm = (value: string) =>
    guard.current.run(async () => {
      if (!confirmCodeReady(kind, value)) return setError(t("auth.twoFactor.empty"));
      setBusy("code");
      setError(null);
      try {
        await stepUp.mutateAsync({ code: value.trim() });
        setCode("");
        await done();
      } catch (e) {
        setError(
          isApiError(e, "permission_denied") || isApiError(e, "invalid_argument")
            ? t("auth.twoFactor.invalid")
            : isApiError(e, "resource_exhausted")
              ? t("auth.field.rateLimited")
              : t("auth.security.error"),
        );
      } finally {
        setBusy(null);
      }
    });

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title ?? t("ops.confirm.title")}</h2>
        <p className="text-sm text-muted">{body ?? t("ops.confirm.body")}</p>
      </div>

      {passkey ? (
        <div className="space-y-1">
          <FactorTile
            hint={t(busy === "passkey" ? "ops.confirm.passkeyWaiting" : "ops.confirm.passkeyHint")}
            icon={<Fingerprint className="size-4" />}
            isDisabled={!canPasskey || busy === "code"}
            isPending={busy === "passkey"}
            title={t("ops.confirm.passkey")}
            onPress={() => void confirmWithPasskey(false)}
          />
          {!canPasskey ? (
            <p className="text-xs text-muted">{t("ops.confirm.passkeyUnavailable")}</p>
          ) : null}
        </div>
      ) : null}

      {totp ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm(code);
          }}
        >
          {kind === "totp" ? (
            <CodeField
              errorMessage={error}
              errorShownElsewhere
              isDisabled={busy === "passkey"}
              label={t("ops.confirm.code")}
              status={error ? "invalid" : busy === "code" ? "verifying" : "idle"}
              value={code}
              onChange={(v) => {
                setCode(v);
                setError(null);
              }}
              onComplete={(v) => void confirm(v)}
            />
          ) : (
            <TextField
              fullWidth
              isDisabled={busy === "passkey"}
              isInvalid={Boolean(error)}
              isRequired
              name="backupCode"
              value={code}
              onChange={(v) => {
                setCode(cleanCode("backup", v));
                setError(null);
              }}
            >
              <Label>{t("ops.confirm.backupLabel")}</Label>
              <Input
                autoCapitalize="off"
                autoComplete="one-time-code"
                autoCorrect="off"
                className="font-mono tracking-[0.2em]"
                dir="ltr"
                spellCheck={false}
              />
            </TextField>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              isDisabled={busy === "passkey"}
              isPending={busy === "code"}
              type="submit"
              variant="primary"
            >
              {t("ops.confirm.submit")}
            </Button>
            <Button
              isDisabled={busy !== null}
              variant="ghost"
              onPress={() => {
                setKind(kind === "totp" ? "backup" : "totp");
                setCode("");
                setError(null);
              }}
            >
              {t(kind === "totp" ? "ops.confirm.backup" : "ops.confirm.useAppCode")}
            </Button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
