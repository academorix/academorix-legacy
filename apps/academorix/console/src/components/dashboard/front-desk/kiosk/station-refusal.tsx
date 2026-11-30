import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { StatePage } from "@/components/platform";
import { useConsoleSession } from "@/components/console-session/console-session";
import { exitKiosk, setKioskLocked } from "@/functions/desktop.function";
import { identity } from "@/functions/identity.function";
import { useT } from "@/components/i18n/i18n";
import { GRACE_MS, refusalReady } from "@/functions/kiosk-guard.function";
import { pinStorageKey } from "@/functions/kiosk-lock.function";
import { liveModules, useLiveModulesVersion } from "@/functions/remote-config.function";
import { endStationSession } from "@/functions/kiosk-signout.function";

/*
 * What the station route shows when the member may not open it (their role can't, or the front-desk
 * module is off): a calm note with ONE way out, signing out. A refusal page with a link back to the
 * console would be a loop while a station flag is set for this member, and nobody may be trapped
 * (review P2). Sign-out asks the server first, like every station sign-out.
 */
export function StationRefusal({ moduleOff }: { moduleOff: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // No flash of the refusal while the module config is still loading (R4): the page that replaces
  // it is the station itself once the module turns out to be on.
  useLiveModulesVersion();
  const [graceElapsed, setGraceElapsed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setGraceElapsed(true), GRACE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const ready = !moduleOff || refusalReady(liveModules() !== null, graceElapsed);
  const end = async () => {
    setBusy(true);
    setFailed(false);
    const key =
      me?.user.id && me.activeTenantId ? pinStorageKey(me.user.id, me.activeTenantId) : null;
    const ended = await endStationSession({
      serverSignOut: () => identity.signOut(),
      localSignOut: signOut,
      releaseWindow: () => setKioskLocked(false),
      storage: deviceStorage(),
      pinKey: key,
    });
    setBusy(false);
    if (ended === "failed") return setFailed(true);
    await exitKiosk((path, options) => void navigate(path, options), "/signed-out").catch(
      () => void navigate("/signed-out", { replace: true }),
    );
  };
  if (!ready) return <main aria-busy className="min-h-dvh bg-background" />;
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4">
      <StatePage
        actions={
          <Button isPending={busy} variant="secondary" onPress={() => void end()}>
            {failed ? t("console.kiosk.signOutFailed.retry") : t("console.kiosk.refusal.signOut")}
          </Button>
        }
        body={
          failed
            ? t("console.kiosk.signOutFailed.why")
            : moduleOff
              ? t("console.kiosk.refusal.moduleOff")
              : t("console.kiosk.noAccess")
        }
        illustration="primer-kiosk"
        level={1}
        title={t("console.kiosk.title")}
      />
    </main>
  );
}

function deviceStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
