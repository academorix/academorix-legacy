import { Button } from "@heroui/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { exitKiosk, setKioskLocked } from "@/lib/desktop";
import { useT } from "@/lib/i18n";
import {
  clearPin,
  pinStorageKey,
  readPin,
  type LockStorage,
  type PinRecord,
} from "@/lib/kiosk-lock";
import { useIdleLock } from "@/lib/use-idle-lock";

import { useDeskCan } from "../kit";
import { KioskStation } from "./kiosk-station";
import { LockScreen } from "./lock-screen";
import { SettingsDialog } from "./settings-dialog";

/*
 * /front-desk/kiosk — the check-in station, full screen (no console shell). It opens locked:
 * the PIN is on this device only (lib/kiosk-lock.ts), chosen the first time. In the desktop app
 * the lock state is reported to the shell so a locked window can't be closed from the keyboard.
 */

/** The device's storage, or null when the browser refuses it (private modes, policy). */
function deviceStorage(): LockStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function KioskView() {
  const t = useT();
  const navigate = useNavigate();
  const allowed = useDeskCan("reception.use");
  const { me, signOut } = useConsoleSession();
  const storage = useMemo(() => deviceStorage(), []);
  const tenantId = me?.activeTenantId ?? null;
  const userId = me?.user.id ?? null;
  const key = userId && tenantId ? pinStorageKey(userId, tenantId) : null;
  const academy = me?.memberships.find((m) => m.tenant.id === tenantId)?.tenant.name ?? null;

  const [record, setRecord] = useState<PinRecord | null>(() =>
    storage && key ? readPin(storage, key) : null,
  );
  const [locked, setLocked] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const goTo = useCallback((path: string) => void navigate(path), [navigate]);

  // The shell refuses to close a locked window.
  const holdsLock = record !== null && locked;
  useEffect(() => {
    void setKioskLocked(holdsLock).catch(() => undefined);
  }, [holdsLock]);
  useEffect(() => () => void setKioskLocked(false).catch(() => undefined), []);

  const lock = useCallback(() => {
    setSettingsOpen(false);
    setLocked(true);
  }, []);
  useIdleLock(record?.idleMinutes ?? 0, record !== null && !locked, lock);

  const endSession = useCallback(async () => {
    if (storage && key) clearPin(storage, key);
    await setKioskLocked(false).catch(() => undefined);
    await signOut().catch(() => undefined);
    await exitKiosk(goTo, "/signed-out").catch(() => goTo("/signed-out"));
  }, [storage, key, signOut, goTo]);

  const leave = useCallback(() => {
    void exitKiosk(goTo, "/front-desk").catch(() => goTo("/front-desk"));
  }, [goTo]);

  if (!allowed.can || !storage || !key)
    return (
      <main className="grid min-h-dvh place-items-center bg-background px-4">
        <div className="max-w-sm space-y-4 text-center">
          <p
            className="type-small rounded-md bg-surface-secondary px-3 py-2 text-muted"
            role="alert"
          >
            {allowed.can ? t("console.kiosk.noStorage") : t("console.kiosk.noAccess")}
          </p>
          <Button variant="secondary" onPress={() => goTo("/front-desk")}>
            {t("console.kiosk.backToFrontDesk")}
          </Button>
        </div>
      </main>
    );

  if (record === null || locked)
    return (
      <LockScreen
        record={record}
        storage={storage}
        storageKey={key}
        onCancel={leave}
        onPinSaved={(saved) => {
          setRecord(saved);
          setLocked(false);
        }}
        onSignedOut={() => void endSession()}
        onSignOut={() => void endSession()}
        onUnlocked={() => {
          setRecord(readPin(storage, key));
          setLocked(false);
        }}
      />
    );

  return (
    <>
      <KioskStation
        academyName={academy}
        onExit={leave}
        onLock={lock}
        onSettings={() => setSettingsOpen(true)}
      />
      <SettingsDialog
        isOpen={settingsOpen}
        record={record}
        storage={storage}
        storageKey={key}
        onChanged={setRecord}
        onOpenChange={setSettingsOpen}
      />
    </>
  );
}
