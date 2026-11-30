import { useEffect, useState } from "react";

import { useT } from "@/components/i18n/i18n";
import {
  FORGOT_PIN_AFTER_FAILURES,
  MAX_FAILURES,
  verifyPin,
  type LockStorage,
  type PinRecord,
} from "@/functions/kiosk-lock.function";

import { PinPad } from "./pin-pad";

/*
 * Enter the station's PIN and have it checked against this device's record (lib/kiosk-lock.ts):
 * the lock screen, and every action on the unlocked station that needs a member of staff (exit,
 * change PIN, a pickup check). Misses are counted the same everywhere: five slow the pad down for
 * five minutes, the tenth ends the session.
 */
export function PinEntry({
  storage,
  storageKey,
  record,
  onVerified,
  onSignOut,
  onMiss,
}: {
  storage: LockStorage;
  storageKey: string;
  record: PinRecord;
  /** Called with the PIN that was just accepted (a caller that must re-check it can keep it). */
  onVerified: (pin: string) => void;
  /** The last wrong try, or the PIN gone from this device: end the session. */
  onSignOut: () => void;
  /** The miss count after a wrong PIN (or the cooldown's, which is five or more). */
  onMiss?: (failures: number, retryAt: number) => void;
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
      if (r.ok) return onVerified(entry);
      if (r.reason === "cooldown") {
        onMiss?.(FORGOT_PIN_AFTER_FAILURES, r.retryAt);
        setRetryAt(r.retryAt);
        setNow(Date.now());
      } else if (r.reason === "wrong") {
        if (r.signOut) {
          setMessage(t("console.kiosk.lock.signedOut"));
          return onSignOut();
        }
        onMiss?.(r.failures, r.retryAt ?? 0);
        setMessage(t("console.kiosk.lock.wrong", { left: MAX_FAILURES - r.failures }));
        if (r.retryAt) {
          setRetryAt(r.retryAt);
          setNow(Date.now());
        }
      } else {
        // No PIN on this device any more (another window signed out and cleared it).
        onSignOut();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* The PIN's length is not stored, so the pad never submits by itself: ✓ or Enter does. */}
      <PinPad
        disabled={busy || waitingSeconds > 0}
        value={pin}
        onChange={setPin}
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
