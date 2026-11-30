import { createUnlockFlow, passkeysUsableHere, useUnlockActions } from "@academorix/web-ui/lock";
import { Fingerprint } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { CodeField } from "@/components/code-field/code-field";
import { FactorTile } from "@/components/factor-tile/factor-tile";
import { useT } from "@/components/i18n/i18n";
import { cleanCode } from "@/functions/sign-in.function";

/*
 * "Confirm it's you": the account already has a passkey and / or an authenticator app, so the
 * operator proves one in place. Every proof is a step-up on THIS session (CTO 27 Nov 2026): a code
 * goes to `POST /identity/me/step-up`, a passkey to `POST /identity/me/step-up/passkey/*` (one
 * WebAuthn assertion checked against this account's stored key). No new session is made and none
 * is revoked, so other tabs and requests in flight carry on. On success the queries are refetched.
 *
 * Nothing starts by itself (ui.md "Lock screen": press to start): the passkey prompt opens only
 * from its tile, under our own AbortController, which a code, a backup code or leaving the dialog
 * aborts. The code field is never disabled while a prompt is open. A prompt the operator closed,
 * cancelled or let time out is not an error (ui.md 5g.8, ACA-2521): one neutral line (muted,
 * `role="status"`) names the other way in (the authenticator code, or the passkey again when the
 * account has no authenticator), and the code field is never marked invalid. The rules are the
 * lock screen's (`@academorix/web-ui/lock` unlock-flow.ts). Nothing typed is stored or logged.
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
  const actions = useUnlockActions();
  const confirmed = useRef(onConfirmed);
  useEffect(() => {
    confirmed.current = onConfirmed;
  }, [onConfirmed]);
  const canPasskey = passkey && passkeysUsableHere();
  const [flow] = useState(() =>
    createUnlockFlow({
      factors: { passkey, totp, passkeyUsable: canPasskey, emailCode: false },
      actions,
      onUnlocked: () => {
        confirmed.current?.();
        void qc.invalidateQueries();
      },
    }),
  );
  // Leaving ends any open prompt (the browser's sheet closes with it).
  useEffect(() => () => flow.dispose(), [flow]);
  const s = useSyncExternalStore(flow.subscribe, flow.state, flow.state);
  const [code, setCode] = useState("");
  const backup = s.mode === "backup";
  const confirm = (value: string) => {
    // A code ends any open prompt quietly; the field never waited for it.
    if (s.mode === "passkey") flow.useCode();
    flow.submitCode(value);
  };

  const notice = s.notice;
  // A closed passkey prompt: the neutral line names the way in this account has (ACA-2521).
  const line =
    notice?.kind === "passkey_not_used"
      ? t(totp ? "ops.confirm.passkeyCancelledCode" : "ops.confirm.passkeyNotUsed")
      : notice?.kind === "bad_code"
        ? t("auth.twoFactor.invalid")
        : notice?.kind === "rate_limited"
          ? t("auth.field.rateLimited")
          : notice?.kind === "network"
            ? t("auth.error.network")
            : notice?.kind === "error"
              ? notice.message
              : null;
  const quiet = notice?.kind === "passkey_not_used";

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title ?? t("ops.confirm.title")}</h2>
        <p className="text-sm text-muted">{body ?? t("ops.confirm.body")}</p>
      </div>

      {passkey ? (
        <div className="space-y-1">
          <FactorTile
            hint={t(
              s.busy === "passkey" ? "ops.confirm.passkeyWaiting" : "ops.confirm.passkeyHint",
            )}
            icon={<Fingerprint className="size-4" />}
            isDisabled={!canPasskey || s.busy === "code"}
            isPending={s.busy === "passkey"}
            title={t("ops.confirm.passkey")}
            onPress={() => {
              flow.usePasskey();
              flow.unlock();
            }}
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
            confirm(code);
          }}
        >
          {backup ? (
            <TextField
              fullWidth
              isInvalid={notice?.kind === "bad_code"}
              isRequired
              name="backupCode"
              value={code}
              onChange={(v) => setCode(cleanCode("backup", v))}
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
          ) : (
            <CodeField
              errorMessage={quiet ? null : line}
              errorShownElsewhere
              label={t("ops.confirm.code")}
              status={
                notice?.kind === "bad_code" ? "invalid" : s.busy === "code" ? "verifying" : "idle"
              }
              value={code}
              onChange={(v) => setCode(v)}
              onComplete={(v) => confirm(v)}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button isPending={s.busy === "code"} type="submit" variant="primary">
              {t("ops.confirm.submit")}
            </Button>
            <Button
              isDisabled={s.busy === "code"}
              variant="ghost"
              onPress={() => {
                if (s.mode === "passkey") flow.useCode();
                flow.toggleBackup();
                setCode("");
              }}
            >
              {t(backup ? "ops.confirm.useAppCode" : "ops.confirm.backup")}
            </Button>
          </div>
        </form>
      ) : null}

      {line ? (
        <p
          className={quiet ? "text-sm text-muted" : "text-sm text-danger"}
          role={quiet ? "status" : "alert"}
        >
          {line}
        </p>
      ) : null}
    </div>
  );
}
