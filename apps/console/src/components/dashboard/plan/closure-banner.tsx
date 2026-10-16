import { useAcademyClosure } from "@academorix/api/react";
import { Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

/*
 * The academy is closing (docs/policies/tenant-erasure.md): read-only for 30 days, then its data
 * is erased. Shown to every staff member under the top bar, with the date erasure starts; the
 * owner (the server's `canCancel`) gets a way to Settings → Data & privacy to cancel. The server
 * decides (`GET /tenancy/closure`); nothing is recomputed here.
 */
export function ClosureBanner() {
  const { t, format } = useI18n();
  const navigate = useNavigate();
  const staff = useConsoleSession().me?.consoleRole != null;
  const q = useAcademyClosure(staff);
  const c = q.data;
  if (!c || c.status !== "closing") return null;
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-danger/40 bg-danger-soft px-4 py-2 text-danger-soft-foreground sm:px-6"
      data-testid="closing-banner"
      role="alert"
    >
      <Lock aria-hidden className="size-4 shrink-0" />
      <p className="type-small min-w-0 flex-1">
        {t("console.closure.banner", {
          date: c.eraseAfter ? format.date(c.eraseAfter, "long") : "—",
        })}
      </p>
      <Button size="sm" variant="secondary" onPress={() => void navigate("/settings/privacy")}>
        {t(c.canCancel ? "console.closure.review" : "console.closure.details")}
      </Button>
    </div>
  );
}
