import {
  useExtendPortalSession,
  useIntentKey,
  usePortalSession,
  useSignInContext,
  useSignOutPortal,
} from "@academorix/oversight-api/react";
import { ArrowRightFromSquare, Lock, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router";

import { LoadError, Loading } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { Notice } from "@/components/notice/notice";
import { OfflineState } from "@/components/stale-line/stale-line";
import { dataMode } from "@/functions/backend.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import {
  clockOfMs,
  portalExpiryOf,
  portalPhaseOf,
  portalWhyOf,
  type PortalWhy,
} from "@/functions/portal-session.function";
import { signInStartUrl } from "@/functions/signin-url.function";
import { useTick } from "@/hooks/use-tick";

/*
 * The academy portal's door. The portal has no login of its own: the academy signs in to its own Academorix
 * account and comes back with a hand-off that names the academy and the role (owner or admin); the portal
 * session is that (`getPortalSession`). A page of the portal on a real server opens only for a signed-in
 * academy; without one the page says so and offers the sign-in, and tells apart the three ways it can end:
 *
 *   ended        the session ran out or was ended: "sign in again, what you sent is kept"
 *   not_member   the account owns or administers no academy that reports to this authority
 *   failed       the hand-off did not finish: nothing changed, with the reference for the authority
 *
 * The round trip itself is the host's (the Worker's `/auth/start`): the hand-off conversation is the
 * sign-in service's, not the page's (`beginPortalSignIn` is provider-side). A build on sample data has no
 * gate. Signing out ends the portal session only; the academy's own sign-in is not touched.
 */

/** The authority's name for the words: the host's own public context, available before any session. */
function useAuthorityName(): string {
  const context = useSignInContext(window.location.hostname).data;
  return context?.outcome === "found" ? context.realm.shortName : "";
}

export function PortalSignIn({
  why,
  reference,
}: {
  why: PortalWhy | null;
  reference: string | null;
}) {
  const { t } = useI18n();
  const authority = useAuthorityName();
  const location = useLocation();
  // Back to the page the academy was on: the hand-off lands there.
  const next = location.pathname.startsWith("/portal") ? location.pathname : "/portal";
  const start = signInStartUrl(next);
  const key = why ?? "first";
  const icon =
    why === "failed" ? (
      <TriangleExclamation aria-hidden className="size-5" />
    ) : (
      <Lock aria-hidden className="size-5" />
    );
  const label =
    why === "not_member"
      ? t("oversight.portal.signIn.another")
      : why === "failed"
        ? t("oversight.portal.signIn.retry")
        : t("oversight.portal.signIn.button");
  return (
    <div data-testid="portal-sign-in" data-why={key}>
      <EmptyState
        action={
          <Button size="sm" variant="primary" onPress={() => window.location.assign(start)}>
            {label}
          </Button>
        }
        icon={icon}
        title={t(`oversight.portal.signIn.${key}.title`, { authority })}
        why={
          <span className="block space-y-1">
            <span className="block">{t(`oversight.portal.signIn.${key}.body`, { authority })}</span>
            {why === "failed" && reference ? (
              <span className="block text-xs text-muted">
                {t("oversight.portal.signIn.reference", { reference })}
              </span>
            ) : null}
          </span>
        }
      />
    </div>
  );
}

export type PortalAccess = { open: true } | { open: false; screen: ReactNode };

/** Whether a portal page may show, and what shows instead when it may not. */
export function usePortalAccess(): PortalAccess {
  const gated = dataMode === "http";
  const session = usePortalSession();
  const [params] = useSearchParams();
  const [had, setHad] = useState(false);
  const signedIn = session.data === undefined ? undefined : session.data !== null;
  if (session.data && !had) setHad(true);
  const phase = portalPhaseOf({
    gated,
    isPending: session.isPending,
    isError: session.isError,
    paused: session.fetchStatus === "paused",
    signedIn,
  });
  if (phase === "open") return { open: true };
  const retry = () => void session.refetch();
  const screen =
    phase === "error" ? (
      <LoadError error={session.error} onRetry={retry} />
    ) : phase === "offline" ? (
      <OfflineState onRetry={retry} />
    ) : phase === "loading" ? (
      <Loading rows={4} />
    ) : (
      <PortalSignIn {...portalWhyOf(params, had)} />
    );
  return { open: false, screen };
}

/** "Your session ends in 1:45", with the portal's own keep-alive. */
export function PortalSessionNotice() {
  const { t } = useI18n();
  const session = usePortalSession();
  const extend = useExtendPortalSession();
  const data = session.data;
  const now = useTick(Boolean(data), 5000);
  const expiry = data ? portalExpiryOf(data, now, session.dataUpdatedAt) : null;
  const ended = expiry?.state === "ended";
  // The clock says the session is over: ask the server, the answer (signed out) closes the page.
  const refetch = session.refetch;
  useEffect(() => {
    if (ended) void refetch();
  }, [ended, refetch]);
  if (!data || !expiry || expiry.state !== "expiring") return null;
  return (
    <div className="mb-4" data-testid="portal-ending">
      <Notice
        kind="warning"
        role="status"
        title={t("oversight.portal.ending.title", { time: clockOfMs(expiry.remainingMs) })}
      >
        <span className="flex flex-wrap items-center gap-3">
          <span>{t("oversight.portal.ending.body")}</span>
          <Button
            isPending={extend.isPending}
            size="sm"
            variant="primary"
            onPress={() =>
              extend.mutate(undefined as never, {
                onSuccess: () => notify.success(t("oversight.portal.ending.kept")),
                onError: () => notify.error(t("oversight.portal.ending.failed")),
              })
            }
          >
            {t("oversight.portal.ending.keep")}
          </Button>
        </span>
      </Notice>
    </div>
  );
}

/** Ends the portal session only (a real server). */
export function PortalSignOut() {
  const { t } = useI18n();
  const session = usePortalSession();
  const signOut = useSignOutPortal();
  // One key for this sign-out: a press repeated before the page changes is the same sign-out.
  const intent = useIntentKey();
  if (dataMode !== "http" || !session.data) return null;
  return (
    <Button
      isPending={signOut.isPending}
      size="sm"
      variant="ghost"
      onPress={() =>
        signOut.mutate(
          {},
          {
            intentKey: intent,
            onSuccess: () => void session.refetch(),
            onError: () => notify.error(t("oversight.portal.signOut.failed")),
          },
        )
      }
    >
      <ArrowRightFromSquare aria-hidden className="size-4 rtl:rotate-180" />
      {t("oversight.portal.signOut")}
    </Button>
  );
}
