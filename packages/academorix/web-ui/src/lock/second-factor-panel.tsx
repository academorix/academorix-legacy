import { passkeyFailureCopyKey, passkeyFailureRole } from "@academorix/api";
import type { AcademorixLocale, AcademorixMessageKey } from "@academorix/i18n/definitions";
import { createI18nHooks } from "@academorix/i18n/react";
import { Fingerprint } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { OtherWays } from "./other-ways";
import {
  createUnlockFlow,
  otherWays,
  type UnlockActions,
  type UnlockFactors,
  type UnlockFlow,
  type UnlockNotice,
} from "./unlock-flow";

/*
 * The second step, one piece for every place that asks for a second factor on a signed-in session
 * (ACA-2707): the lock screen of the console and Ops, Ops's "Confirm it's you" (the sign-in gate and
 * a sensitive write's step-up) and the console's. The rules are unlock-flow.ts's; this draws them.
 *
 *   - It shows the way the flow is on (passkey first when this browser can run one) and, under it,
 *     "Use another way" with every OTHER way the account has: the passkey, the authenticator code,
 *     a backup code, the emailed code. The list is the server's (`GET /identity/me/security`, read
 *     after the first factor); a way the account lacks is never drawn, so no line says "use a code"
 *     to an account that has none.
 *   - A passkey prompt starts only from the primary button (ui.md "Lock screen": press to start).
 *   - A failed passkey is one plain line from the shared map (`passkeyFailureCopyKey`, ACA-2765): a
 *     cancel is the muted line announced politely (`role="status"`), every other failure the
 *     danger line announced at once (`role="alert"`) and opens "Use another way" at once. "…or use
 *     another way" is said only when the account has another way (`canUseCode`). The line styles
 *     are today's until the error-line set is drawn (ACA-2786 item 5).
 *   - `onCantUse` adds "Can't use any of these?" (Ops: operator recovery after the email link).
 */

const { useI18n } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

/** The app's one code field (each app draws its own until the code field moves here). */
export interface LockCodeFieldProps {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  label: string;
  status: "idle" | "verifying" | "invalid";
  errorMessage: string | null;
  autoFocus: boolean;
}

export interface SecondFactorPanelProps {
  factors: UnlockFactors;
  actions: UnlockActions;
  /** The server accepted the factor. */
  onDone: () => void;
  codeField: (props: LockCodeFieldProps) => ReactNode;
  /** The primary button's words (default "Unlock"; a step-up says "Confirm"). */
  submitLabel?: string;
  /** "Can't use any of these?": shown under the ways when given (Ops operator recovery). */
  onCantUse?: () => void;
}

function useFlow(flow: UnlockFlow) {
  return useSyncExternalStore(flow.subscribe, flow.state, flow.state);
}

export function SecondFactorPanel({
  factors,
  actions,
  onDone,
  codeField,
  submitLabel,
  onCantUse,
}: SecondFactorPanelProps) {
  const { t } = useI18n();
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  // Created once for this panel; nothing is called until a press.
  const [flow] = useState(() =>
    createUnlockFlow({ factors, actions, onUnlocked: () => done.current() }),
  );
  // Leaving ends any open prompt (the browser's sheet closes with it).
  useEffect(() => () => flow.dispose(), [flow]);
  const s = useFlow(flow);
  const [code, setCode] = useState("");
  const codePath = s.mode !== "passkey";
  const passkeyHere = factors.passkey && factors.passkeyUsable;
  const others = otherWays(factors, s.mode);

  const submit = (value: string) => flow.submitCode(value);
  const label =
    s.mode === "email"
      ? t("lock.emailCodeLabel")
      : s.mode === "backup"
        ? t("lock.backupLabel")
        : t("lock.codeLabel");

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (codePath) submit(code);
        else flow.unlock();
      }}
    >
      {s.mode === "passkey" && !passkeyHere ? (
        <p className="text-sm text-muted" role="status">
          {t("factor.passkey.unavailable")}
        </p>
      ) : null}

      {s.mode === "totp" || s.mode === "email"
        ? codeField({
            value: code,
            onChange: (v) => setCode(v),
            onComplete: (v) => submit(v),
            label,
            status:
              s.busy === "code" ? "verifying" : s.notice?.kind === "bad_code" ? "invalid" : "idle",
            errorMessage: s.notice?.kind === "bad_code" ? t("lock.badCode") : null,
            autoFocus: true,
          })
        : null}

      {s.mode === "backup" ? (
        <TextField
          fullWidth
          isInvalid={s.notice?.kind === "bad_code"}
          isRequired
          name="backupCode"
          value={code}
          onChange={(v) => setCode(v.replace(/\s+/g, ""))}
        >
          <Label>{label}</Label>
          <Input
            autoCapitalize="off"
            autoComplete="one-time-code"
            autoCorrect="off"
            autoFocus
            className="font-mono tracking-[0.2em]"
            dir="ltr"
            spellCheck={false}
          />
          {s.notice?.kind === "bad_code" ? (
            <p className="text-sm text-danger" role="alert">
              {t("lock.badCode")}
            </p>
          ) : null}
        </TextField>
      ) : null}

      {s.mode === "email" ? (
        <Button
          fullWidth
          isPending={s.busy === "send"}
          size="sm"
          variant="secondary"
          onPress={() => flow.sendEmailCode()}
        >
          {t("lock.sendEmailCode")}
        </Button>
      ) : null}

      <UnlockNoticeLine hasOtherWay={others.length > 0} notice={s.notice} />

      {s.mode !== "passkey" || passkeyHere ? (
        <Button
          // Focus starts here when the screen opens (ui.md): never on a field that starts a prompt.
          autoFocus={!codePath}
          fullWidth
          isDisabled={s.busy === "send"}
          isPending={s.busy === "passkey" || s.busy === "code"}
          type="submit"
          variant="primary"
        >
          {s.mode === "passkey" ? <Fingerprint aria-hidden className="size-4" /> : null}
          {submitLabel ?? t("lock.unlock")}
        </Button>
      ) : null}
      {s.busy === "passkey" ? (
        <p className="text-center text-sm text-muted" role="status">
          {t("lock.waitingPasskey")}
        </p>
      ) : null}

      <OtherWays
        // A passkey failure that is not a cancel shows the other ways at once.
        forceOpen={s.notice?.kind === "passkey_failed"}
        isDisabled={s.busy === "code"}
        ways={others}
        onCantUse={onCantUse}
        onPick={(way) => {
          setCode("");
          flow.switchTo(way);
        }}
      />
    </form>
  );
}

/**
 * The one line under the second step. `hasOtherWay`: the account has another way here (the
 * server's list; `canUseCode` on the lock screen); without one no line says "use another way".
 */
export function UnlockNoticeLine({
  notice,
  hasOtherWay,
}: {
  notice: UnlockNotice | null;
  hasOtherWay: boolean;
}) {
  const { t } = useI18n();
  if (!notice || notice.kind === "bad_code") return null;
  if (notice.kind === "email_sent")
    return (
      <p className="text-center text-sm text-muted" role="status">
        {t("lock.emailCodeSent", { address: notice.address })}
      </p>
    );
  if (notice.kind === "passkey_not_used" || notice.kind === "passkey_failed") {
    const line = notice.kind === "passkey_not_used" ? "not_used" : notice.failure;
    const role = passkeyFailureRole(line);
    return (
      <p
        className={clsx("text-center text-sm", role === "status" ? "text-muted" : "text-danger")}
        role={role}
      >
        {t(passkeyFailureCopyKey(line, { otherWay: hasOtherWay }))}
      </p>
    );
  }
  return (
    <p className="text-center text-sm text-danger" role="alert">
      {notice.kind === "rate_limited"
        ? t("lock.rateLimited")
        : notice.kind === "network"
          ? t("lock.network")
          : notice.message}
    </p>
  );
}
