import type { AcademorixLocale, AcademorixMessageKey } from "@academorix/i18n/definitions";
import { createI18nHooks } from "@academorix/i18n/react";
import { PersonAvatar } from "@academorix/ui/web";
import { ArrowRightFromSquare, Lock } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { SecondFactorPanel, type LockCodeFieldProps } from "./second-factor-panel";
import type { UnlockActions, UnlockFactors } from "./unlock-flow";

export type { LockCodeFieldProps } from "./second-factor-panel";

/*
 * The lock screen of the console and Ops (ui.md "Lock screen (console and Ops)", CTO 27 Nov 2026).
 * It replaces the whole page while the session is locked: the app unmounts its routes and renders
 * only this. It shows who is signed in (their PersonAvatar, name, role and academy, or "Academorix
 * Ops"), the time, one primary Unlock and a quiet Sign out.
 *
 * It never starts an authentication prompt by itself: there is no effect here that calls the
 * flow; only a press of Unlock (or of "Passkey" in the choice) starts a passkey. "Use another way"
 * always names the other ways (the emailed code among them on the console; on Ops only when the
 * server's factor answer allows it, ACA-2901 f3), and a passkey that ends without one
 * returns to that choice (ACA-2901; second-factor-panel.tsx draws it, unlock-flow.ts holds the
 * rules). Focus starts on Unlock; "Locked" is announced once in a polite live region.
 */

const { useI18n } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

/** A store that never changes: its server snapshot is false and its client one true, so a value read from it turns true once, after mount. */
const subscribeNever = () => () => undefined;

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
  noOtherWay,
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
  /** Shown when no way but the passkey is left (Ops: "ask another operator"; ACA-2901 f3). */
  noOtherWay?: string;
}) {
  const { t } = useI18n();
  // Announced once, after mount: a live region speaks changes, not what it held at first.
  const announce = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );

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
          <Clock />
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
          <SecondFactorPanel
            key={`${factors.passkey}:${factors.totp}:${factors.backupCodes}:${factors.passkeyUsable}:${factors.emailCode}`}
            actions={actions}
            codeField={codeField}
            factors={factors}
            noOtherWay={noOtherWay}
            submitLabel={t("lock.unlock")}
            onDone={onUnlocked}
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

/** The time, in the locale's own clock (the shared formatters). Not a live region: it is not announced. */
function Clock() {
  const { format } = useI18n();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  const text = format.time(now);
  return (
    <time className="font-display text-4xl font-bold tabular-nums" dateTime={now.toISOString()}>
      {text}
    </time>
  );
}
