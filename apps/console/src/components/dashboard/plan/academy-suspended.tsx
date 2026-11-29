import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { Notice } from "@/components/platform";
import { StatePage } from "@/components/platform/state-page";
import { isSafetyPath } from "../safety/emergency-model";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

/*
 * A platform operator suspended the active academy (row 2.41). The server refuses every call into
 * it (`academy_suspended`) and says so on `GET /identity/me` (`academySuspended`); every page
 * shows this instead, except the safety screens, which stay reachable under a notice. The header's academy switcher and account menu stay available.
 */
export function SuspendedGate({ children }: { children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const { pathname } = useLocation();
  if (!me?.academySuspended) return children;
  const academy = me.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name;
  // Safety screens (the emergency alert, pickup, safeguarding, incidents, medical) stay reachable:
  // we say why everything else is locked and show whatever the server answers for each call.
  if (isSafetyPath(pathname))
    return (
      <div className="space-y-4">
        <Notice kind="warning" title={t("academy.suspended.title")}>
          {t("academy.suspended.safetyKept", { academy: academy ?? "" })}
        </Notice>
        {children}
      </div>
    );
  return (
    <StatePage
      actions={
        <Button
          variant="secondary"
          onPress={() => void signOut().then(() => navigate("/sign-in", { replace: true }))}
        >
          {t("console.shell.signOut")}
        </Button>
      }
      body={t("academy.suspended.body", { academy: academy ?? "" })}
      className="py-20"
      illustration="error"
      title={t("academy.suspended.title")}
    />
  );
}
