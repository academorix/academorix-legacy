import { Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import {
  DEFAULT_IDLE_MINUTES,
  MAX_FAILURES,
  readPin,
  savePin,
  verifyPin,
  type IdleMinutes,
  type LockStorage,
  type PinRecord,
} from "@/lib/kiosk-lock";
import { useT } from "@/lib/i18n";

import { IdlePicker } from "./idle-picker";
import { PinPad } from "./pin-pad";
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
  onSignedOut,
  onSignOut,
  onCancel,
}: {
  storage: LockStorage;
  storageKey: string;
  /** The PIN on this device; null on the first run. */
  record: PinRecord | null;
  onUnlocked: () => void;
  onPinSaved: (record: PinRecord) => void;
  /** Too many wrong PINs: the lock is already cleared; end the session. */
  onSignedOut: () => void;
  /** "Forgot the PIN": clear the lock and end the session. */
  onSignOut: () => void;
  /** Leave the station (first run only — a locked station can't be left without the PIN). */
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8">
      <div className="w-full max-w-sm space-y-6">
        <header className="space-y-2 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-accent-soft text-accent-soft-foreground">
            <Lock aria-hidden className="size-6" />
          </span>
          <h1 className="type-h2">
            {record ? t("console.kiosk.lock.unlockTitle") : t("console.kiosk.lock.setupTitle")}
          </h1>
          {record ? (
            <p className="type-small text-muted">{t("console.kiosk.lock.unlockBody")}</p>
          ) : null}
        </header>
        {record ? (
          <Unlock
            record={record}
            storage={storage}
            storageKey={storageKey}
            onSignedOut={onSignedOut}
            onUnlocked={onUnlocked}
          />
        ) : (
          <FirstRun
            storage={storage}
            storageKey={storageKey}
            onCancel={onCancel}
            onPinSaved={onPinSaved}
          />
        )}
        {record ? (
          <div className="text-center">
            <Button size="sm" variant="ghost" onPress={onSignOut}>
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
          await savePin(storage, storageKey, pin, idle);
          const saved = readPin(storage, storageKey);
          if (!saved) throw new Error("not_saved");
          onPinSaved(saved);
        }}
      />
      <IdlePicker value={idle} onChange={setIdle} />
      <div className="text-center">
        <Button size="sm" variant="ghost" onPress={onCancel}>
          {t("console.kiosk.lock.cancel")}
        </Button>
      </div>
    </div>
  );
}

function Unlock({
  storage,
  storageKey,
  record,
  onUnlocked,
  onSignedOut,
}: {
  storage: LockStorage;
  storageKey: string;
  record: PinRecord;
  onUnlocked: () => void;
  onSignedOut: () => void;
}) {
  const t = useT();
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Epoch ms until which attempts are refused (from the stored record, then from each miss). */
  const [retryAt, setRetryAt] = useState(record.lockedUntil);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (retryAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= retryAt) {
        window.clearInterval(timer);
        setMessage(null);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  const waitingSeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const submit = async (entry: string) => {
    if (busy || waitingSeconds > 0) return;
    setBusy(true);
    try {
      const r = await verifyPin(storage, storageKey, entry, Date.now());
      setPin("");
      if (r.ok) return onUnlocked();
      if (r.reason === "cooldown") {
        setRetryAt(r.retryAt);
        setNow(Date.now());
      } else if (r.reason === "wrong") {
        if (r.signOut) {
          setMessage(t("console.kiosk.lock.signedOut"));
          return onSignedOut();
        }
        setMessage(t("console.kiosk.lock.wrong", { left: MAX_FAILURES - r.failures }));
        if (r.retryAt) {
          setRetryAt(r.retryAt);
          setNow(Date.now());
        }
      } else {
        // No PIN on this device any more (another window signed out and cleared it): end this session too.
        onSignedOut();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PinPad
        disabled={busy || waitingSeconds > 0}
        maxLength={record.length}
        value={pin}
        onChange={(next) => {
          setPin(next);
          // The keypad submits itself on the last digit of the stored length.
          if (next.length === record.length) void submit(next);
        }}
        onSubmit={() => void submit(pin)}
      />
      <p aria-live="polite" className="type-small min-h-5 text-center text-danger" role="status">
        {waitingSeconds > 0
          ? t("console.kiosk.lock.cooldown", { time: clock(waitingSeconds) })
          : message}
      </p>
    </div>
  );
}

/** 295 → "4:55". */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
