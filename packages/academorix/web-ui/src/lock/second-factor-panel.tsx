import { passkeyFailureCopyKey, passkeyFailureRole } from "@academorix/api";
import type { AcademorixLocale, AcademorixMessageKey } from "@academorix/i18n/definitions";
import { createI18nHooks } from "@academorix/i18n/react";
import { Envelope, Fingerprint, Key, Smartphone } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import {
  createUnlockFlow,
  hasFallback,
  type UnlockActions,
  type UnlockFactors,
  type UnlockFlow,
  type UnlockMode,
  type UnlockNotice,
} from "./unlock-flow";

/*
 * The second step, drawn once for the console and Ops (ACA-2901, CTO 30 Nov; the "Use another way"
 * pattern of ACA-2707): the lock screen's Unlock and every "Confirm it's you" use it.
 *
 *   - It never opens a passkey prompt by itself: no effect here calls the flow. A passkey starts
 *     from a press (the primary button in passkey mode, or "Passkey" in the choice).
 *   - The choice lists exactly the ways the account HAS and the server WILL ACCEPT for this action
 *     (CTO ruling 30 Nov, ACA-2901 vs ACA-2765). It NAMES each way ("Passkey", "Authenticator
 *     app", "Backup code", "Code by email"), each with its own icon and its name in words, never a
 *     count. "Code by email" is drawn only when the server's answer for this action says so
 *     (`factors.emailCode`, factors.ts: never for an operator). "Use another way" is drawn only
 *     when there is another way; with no way but the passkey, the app's `noOtherWay` line says who
 *     can help, never an empty choice.
 *   - A failed passkey is one plain line from the shared map (`passkeyFailureCopyKey`, ACA-2765): a
 *     cancel is the muted line announced politely (`role="status"`), every other failure the
 *     danger line announced at once (`role="alert"`); either way the choice is on screen. "…or use
 *     another way" is said only when the account has another way (`hasFallback`). The line styles
 *     are today's until the error-line set is drawn (ACA-2786 item 5).
 *   - `onCantUse` adds "Can't use any of these?" under the choice (Ops: operator recovery, ACA-2707).
 *
 * The rules live in unlock-flow.ts and are tested there; this file only draws them.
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

/** Each way's name: the factor itself, never a count of the others. */
export const WAY_NAME_KEY: Record<UnlockMode, AcademorixMessageKey> = {
  passkey: "lock.way.passkey",
  totp: "lock.way.totp",
  backup: "lock.way.backup",
  email: "lock.way.email",
};

function WayIcon({ mode }: { mode: UnlockMode }) {
  const cls = "size-4 shrink-0";
  if (mode === "passkey") return <Fingerprint aria-hidden className={cls} />;
  if (mode === "totp") return <Smartphone aria-hidden className={cls} />;
  if (mode === "backup") return <Key aria-hidden className={cls} />;
  return <Envelope aria-hidden className={cls} />;
}

function useFlow(flow: UnlockFlow) {
  return useSyncExternalStore(flow.subscribe, flow.state, flow.state);
}

export interface SecondFactorPanelProps {
  factors: UnlockFactors;
  actions: UnlockActions;
  /** The server accepted the factor. */
  onDone: () => void;
  codeField: (props: LockCodeFieldProps) => ReactNode;
  /** The primary press: "Unlock" on the lock screen (the default), "Confirm" in a dialog. */
  submitLabel?: string;
  /** Focus the primary button when the panel opens (never a field that starts a prompt). */
  focusPrimary?: boolean;
  /** "Can't use any of these?": shown under the choice when given (Ops operator recovery). */
  onCantUse?: () => void;
  /**
   * Shown when no way but the passkey is left (Ops: "ask another operator", ACA-2901 f3; the
   * console's lock screen always has the emailed code for a passkey-only member, from the server).
   */
  noOtherWay?: string;
}

export function SecondFactorPanel({
  factors,
  actions,
  onDone,
  codeField,
  submitLabel,
  focusPrimary = true,
  onCantUse,
  noOtherWay,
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
  const ways = flow.ways();
  const choiceId = useId();
  const noOtherWayLine =
    noOtherWay && !hasFallback(factors) ? (
      <p className="text-center text-sm text-muted" role="status">
        {noOtherWay}
      </p>
    ) : null;

  const pick = (way: UnlockMode) => {
    setCode("");
    flow.pick(way);
  };

  if (s.choosing)
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium" id={choiceId}>
          {t("lock.chooseWay")}
        </p>
        {factors.passkey && !factors.passkeyUsable ? (
          <p className="text-sm text-muted" role="status">
            {t("lock.passkeyNotHere")}
          </p>
        ) : null}
        <UnlockNoticeLine hasOtherWay={hasFallback(factors)} notice={s.notice} />
        {ways.length > 0 ? (
          <div aria-labelledby={choiceId} className="flex flex-col gap-2" role="group">
            {ways.map((way, i) => (
              <Button
                key={way}
                // The first way takes focus, so a keyboard lands on the choice, not behind it.
                autoFocus={i === 0}
                className="justify-start"
                fullWidth
                isDisabled={s.busy !== null}
                variant="secondary"
                onPress={() => pick(way)}
              >
                <WayIcon mode={way} />
                {t(WAY_NAME_KEY[way])}
              </Button>
            ))}
          </div>
        ) : null}
        {noOtherWayLine}
        {onCantUse ? (
          <div className="flex justify-center">
            <Button isDisabled={s.busy !== null} size="sm" variant="ghost" onPress={onCantUse}>
              {t("factor.cantUseAny")}
            </Button>
          </div>
        ) : null}
      </div>
    );

  const codePath = s.mode !== "passkey";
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
        if (codePath) flow.submitCode(code);
        else flow.unlock();
      }}
    >
      <p className="flex items-center justify-center gap-1.5 text-sm text-muted">
        <WayIcon mode={s.mode} />
        {t(WAY_NAME_KEY[s.mode])}
      </p>

      {s.mode === "totp" || s.mode === "email"
        ? codeField({
            value: code,
            onChange: (v) => setCode(v),
            onComplete: (v) => flow.submitCode(v),
            label,
            status:
              s.busy === "code" ? "verifying" : s.notice?.kind === "bad_code" ? "invalid" : "idle",
            errorMessage: s.notice?.kind === "bad_code" ? t("lock.badCode") : null,
            autoFocus: s.mode === "totp",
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
          // Asking for the mail is a press of its own: nothing is sent by choosing the way.
          autoFocus
          fullWidth
          isPending={s.busy === "send"}
          size="sm"
          variant="secondary"
          onPress={() => flow.sendEmailCode()}
        >
          <Envelope aria-hidden className="size-4" />
          {t("lock.sendEmailCode")}
        </Button>
      ) : null}

      <UnlockNoticeLine hasOtherWay={hasFallback(factors)} notice={s.notice} />

      <Button
        // Focus starts here in passkey mode (ui.md): the press, never the page, starts a prompt.
        autoFocus={focusPrimary && !codePath}
        fullWidth
        isDisabled={s.busy === "send"}
        isPending={s.busy === "passkey" || s.busy === "code"}
        type="submit"
        variant="primary"
      >
        {s.mode === "passkey" ? <Fingerprint aria-hidden className="size-4" /> : null}
        {submitLabel ?? t("lock.unlock")}
      </Button>
      {s.busy === "passkey" ? (
        <p className="text-center text-sm text-muted" role="status">
          {t("lock.waitingPasskey")}
        </p>
      ) : null}

      {ways.length > 1 ? null : noOtherWayLine}
      {ways.length > 1 ? (
        <div className="flex justify-center">
          <Button
            isDisabled={s.busy === "code"}
            size="sm"
            variant="ghost"
            onPress={() => flow.chooseAnother()}
          >
            {t("lock.useAnotherWay")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/**
 * The one line under the second step. `hasOtherWay`: the account has another way here (the
 * server's list; `hasFallback`); without one no line says "use another way".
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
