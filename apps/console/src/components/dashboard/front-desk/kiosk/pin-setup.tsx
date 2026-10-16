import { useState } from "react";

import {
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  isPinShape,
  isWeakPin,
  type IdleMinutes,
} from "@/lib/kiosk-lock";
import { useT } from "@/lib/i18n";

import { PinPad } from "./pin-pad";

/**
 * Choose a PIN, then enter it again. A weak PIN or two that differ send the person back to the
 * start with the reason. `onChosen` gets the PIN once both entries match; it may be async (the
 * hash is derived there) and a rejection is shown as "couldn't be saved".
 */
export function PinSetup({
  idleMinutes,
  onChosen,
}: {
  idleMinutes?: IdleMinutes;
  onChosen: (pin: string) => Promise<void> | void;
}) {
  const t = useT();
  const [first, setFirst] = useState<string | null>(null);
  const [entry, setEntry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  void idleMinutes;

  const submit = async () => {
    if (first === null) {
      if (!isPinShape(entry)) return;
      if (isWeakPin(entry)) {
        setError(t("console.kiosk.lock.weak"));
        setEntry("");
        return;
      }
      setError(null);
      setFirst(entry);
      setEntry("");
      return;
    }
    if (entry !== first) {
      setError(t("console.kiosk.lock.mismatch"));
      setFirst(null);
      setEntry("");
      return;
    }
    setBusy(true);
    try {
      await onChosen(entry);
    } catch {
      setError(t("console.kiosk.lock.saveFailed"));
      setFirst(null);
      setEntry("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-center">
      <p className="type-h3" id="kiosk-pin-step">
        {first === null
          ? t("console.kiosk.lock.chooseHeading")
          : t("console.kiosk.lock.confirmHeading")}
      </p>
      <p className="type-small text-muted">
        {t("console.kiosk.lock.setupBody", { min: PIN_MIN_LENGTH, max: PIN_MAX_LENGTH })}
      </p>
      <PinPad disabled={busy} value={entry} onChange={setEntry} onSubmit={() => void submit()} />
      <p aria-live="polite" className="type-small min-h-5 text-danger" role="status">
        {error}
      </p>
    </div>
  );
}
