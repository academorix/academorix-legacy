import { useExitSupportSession, useSupportSession } from "@academorix/api/react";
import { ShieldExclamation, Eye } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { StripRead } from "@/components/platform/shell/strip-model";
import { StripWords } from "@/components/platform/shell/strip-pending";
import { analytics } from "@/components/analytics/analytics";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";
import {
  endSupportSession,
  isSupportEndedError,
  isSupportFinancialError,
  readSupportToken,
  SUPPORT_SESSION_AT_LOAD,
} from "@/functions/support-session.function";

/*
 * The Impersonation Banner (spec 046, criteria 3.2, 3.6, 8.3). On every console screen while
 * the server's Acting-For Marker is set (`supportSession().actingFor`): who the operator is
 * viewing as, a live countdown to the session's end and "Exit support session". It cannot be
 * dismissed. While it shows, analytics replay is off and every event is tagged impersonated.
 *
 * It is the most severe banner of the app strip's one slot (`../platform/shell/strip-model.ts`). A tab
 * that loaded with a support credential is in the session from its first paint, so the strip is
 * decided at once and the bar paints in its final shape while the session's details load.
 *
 * `SupportSessionWatch` (mounted with the strip, whatever the slot shows) watches every request
 * of the tab: "support access ended" (the grant was revoked or expired) drops the credential and
 * returns to the operator console; a refused financial write says why in the reader's language.
 */

/** The app strip's read: a credential in this tab, or the server's marker. */
export function useImpersonationStripRead(): StripRead {
  const session = useSupportSession();
  if (SUPPORT_SESSION_AT_LOAD) return { settled: true, show: true };
  return { settled: session.status !== "pending", show: Boolean(session.data?.actingFor) };
}

/** The tab's support-session duties: analytics tagging, the end of the session, refused writes. */
export function SupportSessionWatch() {
  const session = useSupportSession();
  const actingFor = session.data?.actingFor ?? null;
  useSupportWatcher();

  // Replay + tagging follow the marker (the tab was already tagged at load if it holds a token).
  useEffect(() => {
    analytics.setImpersonated(actingFor !== null || readSupportToken() !== null);
  }, [actingFor]);

  // This tab holds a credential but the server no longer marks the session: it ended.
  const answered = session.isSuccess;
  useEffect(() => {
    if (SUPPORT_SESSION_AT_LOAD && answered && actingFor === null)
      endSupportSession({ ended: true });
  }, [answered, actingFor]);
  return null;
}

export function ImpersonationBanner() {
  const session = useSupportSession();
  const actingFor = session.data?.actingFor ?? null;
  if (actingFor) return <BannerView actingFor={actingFor} />;
  // The credential is there and the session's details are on their way: the same bar, waiting.
  return SUPPORT_SESSION_AT_LOAD ? <BannerPending /> : null;
}

const BAR =
  "flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-danger/40 bg-danger-soft px-3 py-2 text-danger-soft-foreground sm:px-4";

/** A member's name of a usual length: it sizes the waiting bar's line, never shown. */
const SIZER_NAME = "Xxxxxx Xxxxxxxx";

/**
 * The bar while the session's details load: the real bar's rows (the "viewing as" line, the
 * countdown, Exit) with their words under skeletons, so on a phone it wraps as the bar will.
 */
function BannerPending() {
  const { t } = useI18n();
  return (
    <section
      aria-busy="true"
      aria-label={t("console.state.loading")}
      className={BAR}
      data-testid="impersonation-banner"
    >
      <Eye aria-hidden className="size-4 shrink-0" />
      <div className="type-small min-w-0 flex-1 font-medium">
        <StripWords>{t("support.banner.text", { name: SIZER_NAME })}</StripWords>
      </div>
      <span className="type-small tabular-nums">
        <StripWords>{t("support.banner.countdown", { time: "0:00:00" })}</StripWords>
      </span>
      <Button isDisabled className="min-h-11 sm:min-h-8" size="sm" variant="danger">
        {t("support.banner.exit")}
      </Button>
    </section>
  );
}

function BannerView({
  actingFor,
}: {
  actingFor: NonNullable<NonNullable<ReturnType<typeof useSupportSession>["data"]>["actingFor"]>;
}) {
  const { t, format } = useI18n();
  const exit = useExitSupportSession();
  const remaining = useRemaining(actingFor.expiresAt);

  useEffect(() => {
    if (remaining <= 0) endSupportSession({ ended: true });
  }, [remaining]);

  const s = Math.max(0, Math.floor(remaining / 1000));
  const two = (n: number) => format.number(n, { minimumIntegerDigits: 2 });
  const time = `${format.number(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;

  const leave = () =>
    exit.mutate(actingFor.sessionId, {
      onSettled: () => {
        analytics.setImpersonated(false);
        endSupportSession({ ended: false });
      },
    });

  return (
    <section
      aria-label={t("support.banner.text", { name: actingFor.memberName })}
      className={BAR}
      data-testid="impersonation-banner"
    >
      <Eye aria-hidden className="size-4 shrink-0" />
      <p className="type-small min-w-0 flex-1 font-medium">
        {t("support.banner.text", { name: actingFor.memberName })}
        {actingFor.special ? (
          <span className="ms-2 inline-flex items-center gap-1 rounded-control border border-current px-1.5 type-caption">
            <ShieldExclamation aria-hidden className="size-3" />
            {t("support.banner.special")}
          </span>
        ) : null}
      </p>
      <span className="type-small tabular-nums" data-testid="impersonation-countdown">
        {t("support.banner.countdown", { time })}
      </span>
      <Button
        className="min-h-11 sm:min-h-8"
        isPending={exit.isPending}
        size="sm"
        variant="danger"
        onPress={leave}
      >
        {t("support.banner.exit")}
      </Button>
    </section>
  );
}

/** Milliseconds until `iso`, ticking every second. */
function useRemaining(iso: string): number {
  const end = Date.parse(iso);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return Number.isFinite(end) ? end - now : Number.POSITIVE_INFINITY;
}

/** Every failed read / write of the tab, while it holds an impersonation credential. */
function useSupportWatcher(): void {
  const qc = useQueryClient();
  const { t } = useI18n();
  useEffect(() => {
    if (!SUPPORT_SESSION_AT_LOAD) return;
    const onError = (error: unknown) => {
      if (isSupportEndedError(error)) endSupportSession({ ended: true });
      else if (isSupportFinancialError(error)) notify.danger(t("support.error.financial"));
    };
    const offQueries = qc.getQueryCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "error") onError(e.action.error);
    });
    const offMutations = qc.getMutationCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "error") onError(e.action.error);
    });
    return () => {
      offQueries();
      offMutations();
    };
  }, [qc, t]);
}
