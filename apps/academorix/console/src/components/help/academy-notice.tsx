import { useDismissals, useSupportGrants } from "@academorix/api/react";
import { LockOpen } from "@gravity-ui/icons";
import { Link } from "react-router";

import { Notice } from "@/components/platform/notice";
import type { StripRead } from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The academy-wide notice (spec 046, criterion 2.4): while an academy-scope Support Grant is
 * active, owners and admins see who gave it, why and until when. Dismissal is remembered per
 * grant for the person on every device (`ui.dismissals`; a new grant shows again). A banner of the
 * app strip's one slot (`platform/shell/strip-model.ts`).
 */

type Grant = NonNullable<ReturnType<typeof useSupportGrants>["data"]>[number];

const forAcademy = (role: string | null) => role === "owner" || role === "admin";

/** The active academy-scope grant the person has not dismissed. */
function activeAcademyGrant(
  grants: readonly Grant[] | undefined,
  isDismissed: (id: string) => boolean,
): Grant | undefined {
  return grants?.find(
    (g) => g.scope === "academy" && g.status === "active" && !isDismissed(`support-notice:${g.id}`),
  );
}

/** The app strip's read (`platform/shell/strip-model.ts`); the grants are read for owners and admins only. */
export function useSupportAccessStripRead(): StripRead {
  const allowed = forAcademy(useConsoleSession().me?.consoleRole ?? null);
  const grants = useSupportGrants(allowed);
  const dismissals = useDismissals();
  if (!allowed) return { settled: true, show: false };
  const settled = grants.status !== "pending" && dismissals.ready;
  return {
    settled,
    show: settled && activeAcademyGrant(grants.data, dismissals.isDismissed) !== undefined,
  };
}

/**
 * Mounted for owners and admins only (it reads the academy's grants). In the app strip's slot
 * (`slotted`) it keeps its box from the first paint (`strip-pending.tsx`).
 */
export function AcademyNotice({ slotted = false }: { slotted?: boolean }) {
  const role = useConsoleSession().me?.consoleRole ?? null;
  if (forAcademy(role)) return <AcademyNoticeInner slotted={slotted} />;
  return slotted ? <AcademyNoticePending shape="kept" /> : null;
}

/** The notice's one way to the support-access page, the same in the loaded and pending notice. */
function ManageLink() {
  const { t } = useI18n();
  return (
    <Link
      className="type-small inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline sm:min-h-8"
      to="/help/support-access"
    >
      {t("support.notice.manage")}
    </Link>
  );
}

function AcademyNoticeInner({ slotted }: { slotted: boolean }) {
  const { t, format } = useI18n();
  const grants = useSupportGrants();
  const dismissals = useDismissals();
  const grant = activeAcademyGrant(grants.data, dismissals.isDismissed);
  const read: BannerRead =
    grants.status === "pending" || !dismissals.ready ? "pending" : grant ? "show" : "hide";
  const shape = useStripShape(slotted, read);
  if (shape === "pending" || shape === "kept") return <AcademyNoticePending shape={shape} />;
  if (shape === "none" || !grant) return null;

  const dismiss = () => void dismissals.dismiss(`support-notice:${grant.id}`);

  return (
    <Notice
      actions={<ManageLink />}
      data-testid="support-academy-notice"
      dismissLabel={t("support.notice.dismiss")}
      icon={LockOpen}
      kind="warning"
      layout="banner"
      onDismiss={dismiss}
    >
      {t("support.notice.academy", {
        grantor: grant.grantor.name,
        expiresAt: format.dateTime(grant.expiresAt),
        reason: grant.reason,
      })}
    </Notice>
  );
}

/** A grant of a usual length: it sizes the pending notice's lines, never shown. */
const SIZER = {
  grantor: "Xxxxxx Xxxxxxx",
  expiresAt: new Date(Date.UTC(2026, 8, 28, 18, 30)).toISOString(),
  reason: "Xxxx xxxx xxx xxxxxxx xxxxxx",
};

/** The notice's frame, link, close button and lines while the grants are out. */
function AcademyNoticePending({ shape }: { shape: "pending" | "kept" }) {
  const { t, format } = useI18n();
  return (
    <StripHold shape={shape}>
      <Notice
        actions={<ManageLink />}
        dismissLabel={t("support.notice.dismiss")}
        icon={LockOpen}
        kind="warning"
        layout="banner"
        onDismiss={noop}
      >
        <StripWords>
          {t("support.notice.academy", {
            grantor: SIZER.grantor,
            expiresAt: format.dateTime(SIZER.expiresAt),
            reason: SIZER.reason,
          })}
        </StripWords>
      </Notice>
    </StripHold>
  );
}

const noop = () => undefined;
