import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

/*
 * A platform operator suspended the active academy (row 2.41). The server refuses every call into
 * it (`academy_suspended`) and says so on `GET /identity/me` (`academySuspended`); every page
 * shows this instead. The header's academy switcher and account menu stay available.
 */
export function SuspendedGate({ children }: { children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  if (!me?.academySuspended) return <>{children}</>;
  const academy = me.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name;
  return (
    <EmptyState
      action={
        <Button
          variant="secondary"
          onPress={() => void signOut().then(() => navigate("/signed-out", { replace: true }))}
        >
          {t("console.shell.signOut")}
        </Button>
      }
      className="py-20"
      pictogram="symbol"
      title={t("academy.suspended.title")}
      why={t("academy.suspended.body", { academy: academy ?? "" })}
    />
  );
}
