import type { AcademorixLocale, AcademorixMessageKey } from "@academorix/i18n/definitions";
import { createI18nHooks } from "@academorix/i18n/react";
import { PersonAvatar } from "@academorix/ui/web";
import { ArrowRightFromSquare, Fingerprint, Lock } from "@gravity-ui/icons";
import { Button, Card, Input, Label, Spinner, TextField } from "@heroui/react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import {
  canUseCode,
  createUnlockFlow,
  type UnlockActions,
  type UnlockFactors,
  type UnlockFlow,
  type UnlockNotice,
} from "./unlock-flow";

/*
 * The lock screen of the console and Ops (ui.md "Lock screen (console and Ops)", CTO 27 Nov 2026).
 * It replaces the whole page while the session is locked: the app unmounts its routes and renders
 * only this. It shows who is signed in (their PersonAvatar, name, role and academy, or "Academorix
 * Ops"), the time, one primary Unlock and a quiet Sign out.
 *
 * It never starts an authentication prompt by itself: there is no effect here that calls the
 * flow; only a press of Unlock starts a passkey (unlock-flow.ts holds the rules and is tested on
 * its own). Focus starts on Unlock; "Locked" is announced once in a polite live region.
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

export interface LockScreenPerson {
  name: string;
  /** Their public id (`usr_…`): picks their default cast character when there is no photo. */
  publicId: string;
  /** "Head coach", "Operator" … (the caller's words). */
  role: string | null;
  /** The academy's name, or "Academorix Ops". */
  place: string;
  /** An approved official photo (a signed URL), when there is one. */
  photoUrl?: string | null;
}

export function LockScreen({
  person,
  factors,
  factorsError = false,
  onRetryFactors,
  actions,
  onUnlocked,
  onSignOut,
  codeField,
}: {
  person: LockScreenPerson;
  /** What can unlock this account; null while it loads. */
  factors: UnlockFactors | null;
  factorsError?: boolean;
  onRetryFactors?: () => void;
  actions: UnlockActions;
  /** The server accepted the factor: the app shows the page again (and tells its other tabs). */
  onUnlocked: () => void;
  onSignOut: () => void;
  codeField: (props: LockCodeFieldProps) => ReactNode;
}) {
  const { t, locale } = useI18n();
  // Announced once, after mount: a live region speaks changes, not what it held at first.
  const [announce, setAnnounce] = useState(false);
  useEffect(() => setAnnounce(true), []);

  return (
    <main
      aria-label={t("lock.screenLabel")}
      className="grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground"
    >
      <p aria-live="polite" className="sr-only" role="status">
        {announce ? t("lock.announce") : ""}
      </p>
      <Card className="w-full max-w-sm space-y-6 p-6 sm:p-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <PersonAvatar
            kind="staff"
            name={person.name}
            photoUrl={person.photoUrl ?? null}
            publicId={person.publicId}
            size="xl"
          />
          <div className="space-y-1">
            <h1 className="text-xl font-semibold" dir="auto">
              {person.name}
            </h1>
            <p className="text-sm text-muted" dir="auto">
              {[person.role, person.place].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Clock locale={locale} />
          <p aria-hidden className="flex items-center gap-1.5 text-sm text-muted">
            <Lock className="size-4" />
            {t("lock.announce")}
          </p>
        </div>

        {factorsError ? (
          <div className="space-y-2 text-center" role="alert">
            <p className="text-sm text-danger">{t("lock.loadError")}</p>
            {onRetryFactors ? (
              <Button size="sm" variant="secondary" onPress={onRetryFactors}>
                {t("lock.retry")}
              </Button>
            ) : null}
          </div>
        ) : factors ? (
          <UnlockPanel
            key={`${factors.passkey}:${factors.totp}:${factors.passkeyUsable}:${factors.emailCode}`}
            actions={actions}
            codeField={codeField}
            factors={factors}
            onUnlocked={onUnlocked}
          />
        ) : (
          <p className="flex items-center justify-center gap-2 text-sm text-muted" role="status">
            <Spinner size="sm" />
            {t("lock.loading")}
          </p>
        )}

        <div className="flex justify-center border-t border-separator pt-4">
          <Button size="sm" variant="ghost" onPress={onSignOut}>
            <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("lock.signOut")}
          </Button>
        </div>
      </Card>
    </main>
  );
}

/** The time, in the locale's own clock. Not a live region: it is not announced. */
function Clock({ locale }: { locale: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  let text: string;
  try {
    text = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(now);
  } catch {
    text = now.toLocaleTimeString();
  }
  return (
    <time className="font-display text-4xl font-bold tabular-nums" dateTime={now.toISOString()}>
      {text}
    </time>
  );
}

function useFlow(flow: UnlockFlow) {
  return useSyncExternalStore(flow.subscribe, flow.state, flow.state);
}

function UnlockPanel({
  factors,
  actions,
  onUnlocked,
  codeField,
}: {
  factors: UnlockFactors;
  actions: UnlockActions;
  onUnlocked: () => void;
  codeField: (props: LockCodeFieldProps) => ReactNode;
}) {
  const { t } = useI18n();
  const unlocked = useRef(onUnlocked);
  useEffect(() => {
    unlocked.current = onUnlocked;
  }, [onUnlocked]);
  // Created once for this panel; nothing is called until a press.
  const [flow] = useState(() =>
    createUnlockFlow({ factors, actions, onUnlocked: () => unlocked.current() }),
  );
  // Leaving the screen ends any open prompt (the browser's sheet closes with it).
  useEffect(() => () => flow.dispose(), [flow]);
  const s = useFlow(flow);
  const [code, setCode] = useState("");
  const codePath = s.mode !== "passkey";
  const passkeyHere = factors.passkey && factors.passkeyUsable;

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
          {t("lock.passkeyUnavailable")}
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

      <Notice notice={s.notice} />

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
          {t("lock.unlock")}
        </Button>
      ) : null}
      {s.busy === "passkey" ? (
        <p className="text-center text-sm text-muted" role="status">
          {t("lock.waitingPasskey")}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        {s.mode === "passkey" && canUseCode(factors) ? (
          <Button size="sm" variant="ghost" onPress={() => flow.useCode()}>
            {t("lock.useCode")}
          </Button>
        ) : null}
        {codePath && passkeyHere ? (
          <Button size="sm" variant="ghost" onPress={() => flow.usePasskey()}>
            {t("lock.usePasskey")}
          </Button>
        ) : null}
        {(s.mode === "totp" || s.mode === "backup") && factors.totp ? (
          <Button
            isDisabled={s.busy === "code"}
            size="sm"
            variant="ghost"
            onPress={() => {
              setCode("");
              flow.toggleBackup();
            }}
          >
            {t(s.mode === "backup" ? "lock.useAppCode" : "lock.useBackup")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function Notice({ notice }: { notice: UnlockNotice | null }) {
  const { t } = useI18n();
  if (!notice || notice.kind === "bad_code") return null;
  if (notice.kind === "passkey_not_used" || notice.kind === "email_sent")
    return (
      <p className="text-center text-sm text-muted" role="status">
        {notice.kind === "email_sent"
          ? t("lock.emailCodeSent", { address: notice.address })
          : t("lock.passkeyNotUsed")}
      </p>
    );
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
