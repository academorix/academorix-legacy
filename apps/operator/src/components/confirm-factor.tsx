import { isApiError } from "@academorix/api";
import { useConfirmSecondFactor } from "@academorix/api/react";
import { isIdentityError, passkeyErrorName } from "@academorix/identity";
import { Fingerprint } from "@gravity-ui/icons";
import { Button, Input, InputOTP, Label, REGEXP_ONLY_DIGITS, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { identity } from "@/lib/backend";
import { confirmCodeReady } from "@/lib/confirm";
import { passkeysSupported } from "@/lib/enrol";
import { useT } from "@/lib/i18n";
import { cleanCode } from "@/lib/sign-in";

/*
 * "Confirm it's you": the account already has a passkey and / or an authenticator app, so the
 * operator proves one in place instead of setting up another. The server decides: a code goes to
 * `POST /identity/me/step-up`, which verifies it and upgrades this session; a passkey is a sign-in
 * with it (Better Auth verifies the assertion and the session records the factor). On success the
 * queries are refetched and the gate opens, with no sign-out. Nothing typed is stored or logged.
 */

export function ConfirmFactor({
  passkey,
  totp,
  title,
  body,
  onConfirmed,
}: {
  passkey: boolean;
  totp: boolean;
  /** The heading and line above the factors (default: the gate's "Confirm it's you"). */
  title?: string;
  body?: string;
  /** Called once the server accepted the factor (the step-up dialog answers its request here). */
  onConfirmed?: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const stepUp = useConfirmSecondFactor();
  const [kind, setKind] = useState<"totp" | "backup">("totp");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"passkey" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  async function confirmWithPasskey() {
    setBusy("passkey");
    setError(null);
    try {
      const outcome = await identity.signInPasskey();
      if (outcome.status === "signed_in") await done();
      else setError(t("auth.signIn.error.generic"));
    } catch (e) {
      if (isIdentityError(e, "network")) setError(t("auth.error.network"));
      else if (isIdentityError(e, "cancelled")) setError(t("auth.signIn.error.passkeyCancelled"));
      else {
        const key = `auth.passkey.error.${passkeyErrorName(e)}`;
        setError(t.dynamic(key, key));
      }
    } finally {
      setBusy(null);
    }
  }

  async function confirm(value: string) {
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
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title ?? t("ops.confirm.title")}</h2>
        <p className="text-sm text-muted">{body ?? t("ops.confirm.body")}</p>
      </div>

      {passkey ? (
        <div className="space-y-1">
          <Button
            className="h-auto w-full flex-col items-start gap-1 py-3 text-start"
            isDisabled={!canPasskey}
            isPending={busy === "passkey"}
            variant="secondary"
            onPress={() => void confirmWithPasskey()}
          >
            <span className="flex items-center gap-2 font-semibold">
              <Fingerprint aria-hidden className="size-4" />
              {t("ops.confirm.passkey")}
            </span>
            <span className="text-xs font-normal text-muted">{t("ops.confirm.passkeyHint")}</span>
          </Button>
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
            <div className="space-y-2">
              <Label htmlFor="ops-confirm-otp">{t("ops.confirm.code")}</Label>
              <InputOTP
                autoFocus
                autoComplete="one-time-code"
                id="ops-confirm-otp"
                inputMode="numeric"
                isInvalid={Boolean(error)}
                maxLength={6}
                name="code"
                pattern={REGEXP_ONLY_DIGITS}
                value={code}
                onChange={(v) => {
                  setCode(cleanCode("code", v));
                  setError(null);
                }}
                onComplete={(v) => void confirm(v)}
              >
                <InputOTP.Group dir="ltr">
                  {[0, 1, 2].map((i) => (
                    <InputOTP.Slot key={i} index={i} />
                  ))}
                </InputOTP.Group>
                <InputOTP.Separator />
                <InputOTP.Group dir="ltr">
                  {[3, 4, 5].map((i) => (
                    <InputOTP.Slot key={i} index={i} />
                  ))}
                </InputOTP.Group>
              </InputOTP>
            </div>
          ) : (
            <TextField
              fullWidth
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
            <Button isPending={busy === "code"} type="submit" variant="primary">
              {t("ops.confirm.submit")}
            </Button>
            <Button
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
