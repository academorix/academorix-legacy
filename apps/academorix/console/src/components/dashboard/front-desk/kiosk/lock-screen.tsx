import { Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import { useT } from "@/components/i18n/i18n";
import {
  DEFAULT_IDLE_MINUTES,
  forgotPinOffered,
  savePin,
  type IdleMinutes,
  type LockStorage,
  type PinRecord,
} from "@/functions/kiosk-lock.function";

import { IdlePicker } from "./idle-picker";
import { PinEntry } from "./pin-entry";
import { PinSetup } from "./pin-setup";

/*
 * What the station shows instead of its content: the first time on a device, choose a PIN; after
 * that, enter it. Nothing behind this screen is rendered, so no athlete's name sits in the page
 * while the station is locked.
 */
export function LockScreen({
  storage,
  storageKey,
  record,
  onUnlocked,
  onPinSaved,
  onSignOut,
  onCancel,
}: {
  storage: LockStorage;
  storageKey: string;
  /** The PIN on this device; null on the first run. */
  record: PinRecord | null;
  onUnlocked: () => void;
  onPinSaved: (record: PinRecord) => void;
  /** "Forgot the PIN", the last wrong try, or the PIN gone from this device: end the session. */
  onSignOut: () => void;
  /** Leave the station (first run only: a locked station can't be left without the PIN). */
  onCancel: () => void;
}) {
  const t = useT();
  // "Forgot the PIN" signs out, so it appears only once five wrong tries started the cooldown
  // (review P1): never on a fresh lock screen. The count survives a reload (it is in the record).
  const [failures, setFailures] = useState(record?.failures ?? 0);
  const [lockedUntil, setLockedUntil] = useState(record?.lockedUntil ?? 0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);
  return (
    <main
      aria-labelledby="kiosk-lock-title"
      className="grid min-h-dvh place-items-center bg-background px-4 py-8"
      data-testid="kiosk-lock-screen"
    >
      <div className="w-full max-w-sm space-y-6">
        <header className="space-y-2 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
            <Lock aria-hidden className="size-6" />
          </span>
          <h1 className="type-h2" id="kiosk-lock-title">
            {record ? t("console.kiosk.lock.unlockTitle") : t("console.kiosk.lock.setupTitle")}
          </h1>
          {record ? (
            <p className="type-small text-muted">{t("console.kiosk.lock.unlockBody")}</p>
          ) : null}
        </header>
        {record ? (
          <PinEntry
            record={record}
            storage={storage}
            storageKey={storageKey}
            onMiss={(n, until) => {
              setFailures((f) => Math.max(f, n));
              setLockedUntil((u) => Math.max(u, until));
              setNow(Date.now());
            }}
            onSignOut={onSignOut}
            onVerified={onUnlocked}
          />
        ) : (
          <FirstRun
            storage={storage}
            storageKey={storageKey}
            onCancel={onCancel}
            onPinSaved={onPinSaved}
          />
        )}
        {record && forgotPinOffered(failures, lockedUntil, now) ? (
          <div className="text-center">
            <Button className="min-h-11" size="sm" variant="ghost" onPress={onSignOut}>
              {t("console.kiosk.lock.forgot")}
            </Button>
          </div>
        ) : null}
      </div>
    </main>
  );
}

function FirstRun({
  storage,
  storageKey,
  onPinSaved,
  onCancel,
}: {
  storage: LockStorage;
  storageKey: string;
  onPinSaved: (record: PinRecord) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [idle, setIdle] = useState<IdleMinutes>(DEFAULT_IDLE_MINUTES);
  return (
    <div className="space-y-6">
      <PinSetup
        onChosen={async (pin) => {
          onPinSaved(await savePin(storage, storageKey, pin, idle));
        }}
      />
      <IdlePicker value={idle} onChange={setIdle} />
      <div className="text-center">
        <Button className="min-h-11" size="sm" variant="ghost" onPress={onCancel}>
          {t("console.kiosk.lock.cancel")}
        </Button>
      </div>
    </div>
  );
}
