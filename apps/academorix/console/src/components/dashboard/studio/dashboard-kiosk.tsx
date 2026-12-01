import { useTenant } from "@academorix/tenancy";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { FocusModeShell } from "@/components/platform/focus-mode";
import { Notice } from "@/components/platform/notice";
import { useConsoleSession } from "@/components/console-session/console-session";
import { identity } from "@/functions/identity.function";
import { useT } from "@/components/i18n/i18n";
import { endStationSession } from "@/functions/kiosk-signout.function";
import {
  pinStorageKey,
  readPin,
  type LockStorage,
  type PinRecord,
} from "@/functions/kiosk-lock.function";
import { setKioskLocked } from "@/functions/desktop.function";

import { LockScreen } from "../front-desk/kiosk/lock-screen";
import { PinConfirm } from "../front-desk/kiosk/pin-confirm";
import { KIOSK_REFRESH_MS, kioskRefreshDue } from "./kiosk-model";
import { KioskNamesProvider } from "./kiosk-privacy";

/*
 * Kiosk mode for a dashboard (R1-33): the dashboard full screen on `FocusModeShell`, for a wall
 * or a spare screen. It uses the check-in station's PIN (lib/kiosk-lock.ts, one PIN per member
 * and academy on this device): chosen the first time, asked again to leave, ten wrong tries end
 * the session exactly as at the station. There is no navigation (the sheet covers the shell),
 * names are first names only (`KioskNamesProvider`), medical and safeguarding widgets are left out
 * by the caller (`kioskLayout`), and every query refetches each minute while the screen is
 * visible. The refresh is silent; the screen has no animation of its own, and any motion inside
 * it is switched off when the person prefers reduced motion.
 */

function deviceStorage(): LockStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function DashboardKiosk({
  isOpen,
  title,
  onClose,
  children,
}: {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  /** The dashboard's widgets, already filtered with `kioskLayout`. */
  children: ReactNode;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const { tenant } = useTenant();
  const queryClient = useQueryClient();
  const storage = useMemo(() => deviceStorage(), []);
  const userId = me?.user.id ?? null;
  const tenantId = me?.activeTenantId ?? null;
  const key = userId && tenantId ? pinStorageKey(userId, tenantId) : null;
  const [saved, setSaved] = useState<PinRecord | null>(null);
  const [leaveAsk, setLeaveAsk] = useState<(() => void) | null>(null);
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());

  // The device's PIN, read each time the kiosk opens (it may have been set at the station).
  const record = useMemo(
    () => saved ?? (isOpen && storage && key ? readPin(storage, key) : null),
    [saved, isOpen, storage, key],
  );

  const running = isOpen && record !== null;

  // Auto-refresh: everything on screen reads through the query cache.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (!kioskRefreshDue(document.visibilityState)) return;
      void queryClient.invalidateQueries();
      setUpdatedAt(Date.now());
    }, KIOSK_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [running, queryClient]);

  // The desktop shell may not close the window while the kiosk holds a PIN.
  useEffect(() => {
    if (!running) return;
    void setKioskLocked(true).catch(() => undefined);
    return () => void setKioskLocked(false).catch(() => undefined);
  }, [running]);

  const endSession = useCallback(async () => {
    const ended = await endStationSession({
      serverSignOut: () => identity.signOut(),
      localSignOut: signOut,
      releaseWindow: () => setKioskLocked(false),
      storage,
      pinKey: key,
    });
    if (ended === "ended") void navigate("/signed-out", { replace: true });
  }, [storage, key, signOut, navigate]);

  if (!isOpen) return null;

  if (!storage || !key)
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-background px-4">
        <div className="max-w-md space-y-4">
          <Notice kind="warning" title={t("console.kiosk.dash.noStorage.title")}>
            {t("console.kiosk.dash.noStorage.body")}
          </Notice>
          <button className="type-small text-accent underline" type="button" onClick={onClose}>
            {t("console.kiosk.dash.close")}
          </button>
        </div>
      </div>
    );

  if (!record)
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-background">
        <LockScreen
          record={null}
          storage={storage}
          storageKey={key}
          onCancel={onClose}
          onPinSaved={(r) => setSaved(r)}
          onSignOut={() => void endSession()}
          onUnlocked={() => undefined}
        />
      </div>
    );

  return (
    <>
      <FocusModeShell
        guardExit={(leave) => setLeaveAsk(() => leave)}
        isOpen
        subtitle={tenant?.name}
        title={title}
        updatedAt={updatedAt}
        onClose={onClose}
      >
        <div className="space-y-4 motion-reduce:[&_*]:!animate-none motion-reduce:[&_*]:!transition-none">
          <KioskNamesProvider>{children}</KioskNamesProvider>
        </div>
      </FocusModeShell>
      <PinConfirm
        description={t("console.kiosk.dash.exitDescription")}
        isOpen={leaveAsk !== null}
        record={record}
        storage={storage}
        storageKey={key}
        title={t("console.kiosk.dash.exitTitle")}
        onCancel={() => setLeaveAsk(null)}
        onSignOut={() => void endSession()}
        onVerified={() => {
          const leave = leaveAsk;
          setLeaveAsk(null);
          leave?.();
        }}
      />
    </>
  );
}
