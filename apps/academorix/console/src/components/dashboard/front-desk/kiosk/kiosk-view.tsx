import { useTenant } from "@academorix/tenancy";
import { Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";

import { EmptyState, notify } from "@/components/platform";
import { useConsoleSession } from "@/components/console-session/console-session";
import { identity } from "@/functions/identity.function";
import { emptyStationCache } from "@/functions/kiosk-cache.function";
import { endStationSession } from "@/functions/kiosk-signout.function";
import { exitKiosk, setKioskLocked, type NavigateTo } from "@/functions/desktop.function";
import { useT } from "@/components/i18n/i18n";
import { kioskNavigationAllowed } from "@/functions/kiosk-guard.function";
import {
  clearStationOpen,
  clearStationOpening,
  judgeOpening,
  markStationOpen,
  pinStorageKey,
  readPin,
  settleOpening,
  type LockStorage,
  type OpeningVerdict,
  type PinRecord,
} from "@/functions/kiosk-lock.function";
import { useIdleLock } from "@/hooks/use-idle-lock";

import { useDeskCan } from "../kit";
import { KioskStation } from "./kiosk-station";
import { LockScreen } from "./lock-screen";
import { PinConfirm } from "./pin-confirm";
import { SettingsDialog } from "./settings-dialog";

/*
 * /front-desk/kiosk — the check-in station, full screen (no console shell; `KioskGate` in
 * app/root.tsx). It opens locked: the PIN is on this device only (lib/kiosk-lock.ts, ADR 0036),
 * chosen the first time. In the desktop app the lock state is reported to the shell so a locked
 * window can't be closed from the keyboard (src-tauri/src/kiosk.rs). Once unlocked it is still
 * family-facing, so leaving it (and changing the PIN) takes the staff PIN again. And while it is
 * open it is a station and nothing else: the page can't navigate to the rest of the console
 * (`useBlocker`: Back, a link, a typed in-app route), only out through its own exits. A station
 * that finds its lock record gone signs out rather than offering to set a new PIN. While it is
 * mounted with a PIN the device carries a "station open" flag (lib/kiosk-lock.ts); the console's
 * route gate sends every other route here until a PIN-checked exit or a sign-out clears it.
 */

/** The device's storage, or null when the browser refuses it (private modes, policy). */
function deviceStorage(): LockStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** This tab's storage, or null when the browser refuses it. Not shared with another tab or window. */
function tabStorageOrNull(): LockStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function KioskView() {
  const t = useT();
  const navigate = useNavigate();
  const allowed = useDeskCan("reception.use");
  const { me, signOut } = useConsoleSession();
  const { tenant } = useTenant();
  const storage = useMemo(() => deviceStorage(), []);
  const tabStorage = useMemo(() => tabStorageOrNull(), []);
  const tenantId = me?.activeTenantId ?? null;
  const userId = me?.user.id ?? null;
  const key = userId && tenantId ? pinStorageKey(userId, tenantId) : null;

  const [record, setRecord] = useState<PinRecord | null>(() =>
    storage && key ? readPin(storage, key) : null,
  );
  const [locked, setLocked] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exitAsked, setExitAsked] = useState(false);
  // Review N9: the station opens by in-app navigation, so the console's React Query cache (the
  // reception board's names, walk-in results) came with it. Empty it before anything is shown, but
  // keep the session's own reads (`me`, tenancy, config): without them the console's gate unmounts
  // the station for a spinner and the remount signs the member out (ACA-2239; lib/kiosk-cache.ts).
  const queryClient = useQueryClient();
  useEffect(() => {
    emptyStationCache(queryClient);
  }, [queryClient]);
  // Review L2: no lock record, and nobody opened the station on purpose, means the record was
  // cleared (site data, a typed address, a sign-out that didn't finish). A PIN set here would let
  // anyone in. Review S2: a record that already made ten misses is the same: sign out, never the
  // PIN pad. "Opened on purpose" is the member's own fresh note (first mount) or this tab's marker
  // (a remount of the same opening, ACA-2239): lib/kiosk-lock.ts `judgeOpening`.
  const [verdict] = useState<OpeningVerdict>(() =>
    storage !== null && key !== null
      ? judgeOpening(storage, tabStorage, key, Date.now())
      : { orphaned: false, pressedAt: null },
  );
  const orphaned = verdict.orphaned;

  // Review N6: the note is read once (above), then spent: it must not outlive this mount. Its
  // verdict is kept for this tab until a PIN is saved, the station is left, or it expires.
  useEffect(() => {
    if (storage && key) settleOpening(storage, tabStorage, key, verdict);
  }, [storage, tabStorage, key, verdict]);

  // Review H2: the page leaves only through the station's own exits (`goTo`), or to sign in.
  const leaving = useRef(false);
  const blocker = useBlocker(
    ({ nextLocation }) => !kioskNavigationAllowed(nextLocation.pathname, leaving.current),
  );
  useEffect(() => {
    if (blocker.state === "blocked") blocker.reset();
  }, [blocker]);
  const goTo = useCallback<NavigateTo>(
    (path, options) => {
      leaving.current = true;
      void navigate(path, { replace: true, ...options });
    },
    [navigate],
  );

  // The desktop shell refuses to close the window (Alt+F4, Cmd+W) while a PIN exists, unlocked or
  // not: the only way out is the PIN-checked Exit, which tells the shell first (review N1).
  const holdsLock = record !== null;
  useEffect(() => {
    void setKioskLocked(holdsLock).catch(() => undefined);
  }, [holdsLock]);
  useEffect(() => () => void setKioskLocked(false).catch(() => undefined), []);

  const lock = useCallback(() => {
    setSettingsOpen(false);
    setExitAsked(false);
    // Review L1: a toast ("Pickup blocked", a name) must not sit over the lock screen.
    notify.clearAll();
    setLocked(true);
  }, []);
  useIdleLock(record?.idleMinutes ?? 0, record !== null && !locked, lock);

  // The device remembers the station is open, so the rest of the console stays out of reach (N3).
  useEffect(() => {
    if (storage && key && record !== null) markStationOpen(storage, key);
  }, [storage, key, record]);

  // Signing out clears this device's PIN: the next sign-in sets a new one. The server ends the
  // session FIRST; only once it has answered is the PIN cleared and the station left. If it can't be
  // reached the session is still live, so the station stays locked and offers a retry (review N2).
  const [signOutFailed, setSignOutFailed] = useState(false);
  const endSession = useCallback(async () => {
    notify.clearAll();
    setSignOutFailed(false);
    const ended = await endStationSession({
      serverSignOut: () => identity.signOut(),
      localSignOut: signOut,
      releaseWindow: () => setKioskLocked(false),
      storage,
      tabStorage,
      pinKey: key,
    });
    if (ended === "failed") return setSignOutFailed(true);
    await exitKiosk(goTo, "/signed-out").catch(() => goTo("/signed-out"));
  }, [storage, tabStorage, key, signOut, goTo]);

  // Runs only after the PIN was accepted (or on the first-run screen, where no PIN exists yet).
  const leave = useCallback(() => {
    if (storage) clearStationOpen(storage);
    if (tabStorage) clearStationOpening(tabStorage);
    void exitKiosk(goTo, "/front-desk").catch(() => goTo("/front-desk"));
  }, [goTo, storage, tabStorage]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- ending an orphaned station's session is server work, never done while rendering
    if (orphaned) void endSession();
  }, [orphaned, endSession]);

  if (orphaned || signOutFailed)
    return (
      <main className="grid min-h-dvh place-items-center bg-background px-4">
        <EmptyState
          action={
            signOutFailed ? (
              <Button variant="secondary" onPress={() => void endSession()}>
                {t("console.kiosk.signOutFailed.retry")}
              </Button>
            ) : undefined
          }
          icon={<Lock aria-hidden className="size-6" />}
          title={t("console.kiosk.title")}
          why={
            signOutFailed ? t("console.kiosk.signOutFailed.why") : t("console.kiosk.lock.cleared")
          }
        />
      </main>
    );

  if (!allowed.can || !storage || !key)
    return (
      <main className="grid min-h-dvh place-items-center bg-background px-4">
        <EmptyState
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onPress={() => goTo("/front-desk")}>
                {t("console.kiosk.backToFrontDesk")}
              </Button>
              {/* Never trapped: a member who can't use the station can end the session (review P2). */}
              <Button variant="ghost" onPress={() => void endSession()}>
                {t("console.kiosk.refusal.signOut")}
              </Button>
            </div>
          }
          icon={<Lock aria-hidden className="size-6" />}
          title={t("console.kiosk.title")}
          why={allowed.can ? t("console.kiosk.noStorage") : t("console.kiosk.noAccess")}
        />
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
          // A PIN exists now: the opening's verdict has done its work.
          if (tabStorage) clearStationOpening(tabStorage);
          setRecord(saved);
          setLocked(false);
        }}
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
        academyName={tenant?.name ?? null}
        pin={{ storage, storageKey: key, record, onSignOut: () => void endSession() }}
        onExit={() => setExitAsked(true)}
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
        onSignOut={() => void endSession()}
      />
      <PinConfirm
        description={t("console.kiosk.exit.description")}
        isOpen={exitAsked}
        record={record}
        storage={storage}
        storageKey={key}
        title={t("console.kiosk.exit.title")}
        onCancel={() => setExitAsked(false)}
        onSignOut={() => void endSession()}
        onVerified={() => {
          setExitAsked(false);
          leave();
        }}
      />
    </>
  );
}
