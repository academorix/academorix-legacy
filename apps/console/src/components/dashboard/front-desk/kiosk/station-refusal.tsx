import { Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { exitKiosk, setKioskLocked } from "@/lib/desktop";
import { identity } from "@/lib/identity";
import { useT } from "@/lib/i18n";
import { pinStorageKey } from "@/lib/kiosk-lock";
import { endStationSession } from "@/lib/kiosk-signout";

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
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4">
      <EmptyState
        action={
          <Button isPending={busy} variant="secondary" onPress={() => void end()}>
            {failed ? t("console.kiosk.signOutFailed.retry") : t("console.kiosk.refusal.signOut")}
          </Button>
        }
        icon={<Lock aria-hidden className="size-6" />}
        title={t("console.kiosk.title")}
        why={
          failed
            ? t("console.kiosk.signOutFailed.why")
            : moduleOff
              ? t("console.kiosk.refusal.moduleOff")
              : t("console.kiosk.noAccess")
        }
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
