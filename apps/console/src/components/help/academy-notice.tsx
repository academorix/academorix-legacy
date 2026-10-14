import { useSupportGrants } from "@academorix/api/react";
import { LockOpen, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Link } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { useUiList } from "@/lib/ui-state";
import { mergeDismissed } from "@/lib/ui-state-model";

/*
 * The academy-wide notice (spec 046, criterion 2.4): while an academy-scope Support Grant is
 * active, owners and admins see who gave it, why and until when. Dismissal is remembered per
 * grant in this browser (a new grant shows again).
 */

const DISMISSED_KEY = "academorix.support.notice.dismissed";

function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeDismissed(ids: readonly string[]): void {
  try {
    // Keep the list short: only recent grants matter.
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids.slice(-20)));
  } catch {
    /* storage blocked — dismissed for this page view only */
  }
}

/** Mounted for owners and admins only (it reads the academy's grants). */
export function AcademyNotice() {
  const role = useConsoleSession().me?.consoleRole ?? null;
  if (role !== "owner" && role !== "admin") return null;
  return <AcademyNoticeInner />;
}

function AcademyNoticeInner() {
  const { t, format } = useI18n();
  const grants = useSupportGrants();
  const { value: serverDismissed, add: addDismissed } = useUiList("ui.supportNotice.dismissed");
  // Merge server list (authoritative) with localStorage (optimistic cache)
  const localDismissed = readDismissed();
  const dismissed = mergeDismissed([...serverDismissed, ...localDismissed].slice(-20), "");
  const grant = grants.data?.find(
    (g) => g.scope === "academy" && g.status === "active" && !dismissed.includes(g.id),
  );
  if (!grant) return null;

  const dismiss = () => {
    const next = mergeDismissed(dismissed, grant.id);
    writeDismissed(next);
    addDismissed(grant.id);
  };

  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warning/40 bg-warning-soft px-4 py-2 text-warning-soft-foreground sm:px-6"
      data-testid="support-academy-notice"
      role="status"
    >
      <LockOpen aria-hidden className="size-4 shrink-0" />
      <p className="type-small min-w-0 flex-1">
        {t("support.notice.academy", {
          grantor: grant.grantor.name,
          expiresAt: format.dateTime(grant.expiresAt),
          reason: grant.reason,
        })}
      </p>
      <Link
        className="type-small inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline sm:min-h-8"
        to="/help/support-access"
      >
        {t("support.notice.manage")}
      </Link>
      <Button
        isIconOnly
        aria-label={t("support.notice.dismiss")}
        className="size-11 shrink-0 sm:size-8"
        size="sm"
        variant="ghost"
        onPress={dismiss}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </div>
  );
}
