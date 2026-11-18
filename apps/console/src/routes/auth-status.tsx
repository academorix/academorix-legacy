import {
  useAcceptStaffInvite,
  useSignupAvailability,
  useSwitchTenant,
} from "@academorix/api/react";
import { ArrowRight, CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { authErrors } from "@/components/auth/field-errors";
import { useAuthAcademy } from "@/lib/auth-branding";
import { expiredSessionEmail, safeNext } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import { readHandoff } from "@/lib/console-handoff";
import { forgetInvite, invitePath, rememberInvite } from "@/lib/invite-flow";

/*
 * Spec 044 Requirement 9 — the two places a session ends:
 *
 *   /session-expired?next=…  the session expired or was revoked mid-use. "Sign in again" opens
 *                            sign-in with the email kept (router state, never the URL) and the
 *                            path the person was on, so they land back there (9.1).
 *   /signed-out              after "Sign out": the session, the cached `me` and the query cache
 *                            are already cleared (9.4); a sign-in action.
 */

export function SessionExpiredPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const email = expiredSessionEmail();
  return (
    <AuthFrame context="signin" docTitle={t("auth.sessionExpired.docTitle")}>
      <Card className="space-y-4 p-5" data-testid="session-expired">
        <span className="grid size-10 place-items-center rounded-control bg-warning-soft text-warning-soft-foreground">
          <Clock aria-hidden className="size-5" />
        </span>
        <div className="space-y-1">
          <h1 className="type-h3">{t("auth.sessionExpired.title")}</h1>
          <p className="type-small text-muted">{t("auth.sessionExpired.body")}</p>
          {email ? (
            <p className="type-small font-semibold" dir="ltr">
              {email}
            </p>
          ) : null}
        </div>
        <Button
          fullWidth
          onPress={() =>
            void navigate(`/sign-in?next=${encodeURIComponent(next)}`, { state: { email } })
          }
        >
          {t("auth.sessionExpired.signIn")}
          <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      </Card>
    </AuthFrame>
  );
}

export function SignedOutPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <AuthFrame context="signin" docTitle={t("auth.signedOut.docTitle")}>
      <Card className="space-y-4 p-5" data-testid="signed-out">
        <span className="grid size-10 place-items-center rounded-control bg-success-soft text-success-soft-foreground">
          <CircleCheck aria-hidden className="size-5" />
        </span>
        <div className="space-y-1">
          <h1 className="type-h3">{t("auth.signedOut.title")}</h1>
          <p className="type-small text-muted">{t("auth.signedOut.body")}</p>
        </div>
        <Button fullWidth onPress={() => void navigate("/sign-in")}>
          {t("auth.signedOut.signIn")}
        </Button>
      </Card>
    </AuthFrame>
  );
}

/**
 * `/invite/accept?token=…` — the landing of a staff invite link. The academy's branding comes
 * from the bootstrap (the token is a hint, never shown or sent anywhere else). Signed out: sign
 * in (or create the account) and come back here. Signed in: accept — the server checks that the
 * account's email is the invited one and answers the same "not found" for every other failure.
 */
export function InviteAcceptPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const academy = useAuthAcademy();
  const accept = useAcceptStaffInvite();
  // Invite-only sign-up: the invitee's account already exists (created with the invite), so they
  // sign in with a link to the invited address; "Create an account" would only hit a closed page.
  const signupClosed = useSignupAvailability().data?.open === false;
  const enter = useSwitchTenant();
  // Kept while they sign in or create an account, so every way back lands here.
  useEffect(() => rememberInvite(token), [token]);
  // A brand-new invitee's session has no academy (no console `me`): ask identity directly.
  const session = useQuery({
    queryKey: ["invite-accept", "session"],
    queryFn: () => identity.session().catch(() => null),
    staleTime: 0,
  });
  const signedIn = Boolean(session.data);
  const [error, setError] = useState<string | null>(null);
  const [verifyPending, setVerifyPending] = useState(false);
  const back = invitePath(token);
  const target = `/sign-in?next=${encodeURIComponent(back)}`;
  const name = academy?.name ?? t("auth.invite.thisAcademy");

  const onAccept = () => {
    setError(null);
    accept.mutate(
      { token },
      {
        onSuccess: async (r) => {
          forgetInvite();
          // `active: false` (an unverified account): spent, joins once the email is confirmed.
          // Older servers have no `active` and refuse unverified accounts instead.
          if ((r as { active?: boolean }).active === false) return setVerifyPending(true);
          await enter.mutateAsync({ tenantId: r.tenantId }).catch(() => undefined);
          // A full load, so the console session starts fresh inside the academy.
          window.location.assign("/");
        },
        onError: (err) => {
          // Refused (spent, expired, wrong account): drop the stored copy; the URL still has it.
          forgetInvite();
          const m = authErrors(err, "invite");
          const key = m.fields.invite ?? m.form ?? "auth.invite.error";
          setError(t.dynamic(key, key));
        },
      },
    );
  };

  return (
    <AuthFrame context="signin" docTitle={t("auth.invite.docTitle")}>
      <Card className="space-y-4 p-5" data-testid="invite-accept">
        <div className="space-y-1">
          <h1 className="type-h3">{t("auth.invite.title", { name })}</h1>
          <p className="type-small text-muted">
            {verifyPending
              ? t("auth.invite.verifyEmail", { name })
              : signedIn
                ? t("auth.invite.bodyIn")
                : t(signupClosed ? "auth.invite.bodyOutClosed" : "auth.invite.bodyOut")}
          </p>
        </div>
        {error ? (
          <p className="type-small text-danger" data-testid="invite-error" role="alert">
            {error}
          </p>
        ) : null}
        {error ? (
          // A dead end always has a way out.
          <Button fullWidth variant="secondary" onPress={() => window.location.assign("/")}>
            {t("auth.customHost.goToApp")}
          </Button>
        ) : null}
        {verifyPending ? null : signedIn ? (
          <Button fullWidth isPending={accept.isPending || enter.isPending} onPress={onAccept}>
            {t("auth.invite.accept")}
          </Button>
        ) : (
          <>
            <Button fullWidth isPending={session.isPending} onPress={() => void navigate(target)}>
              {t("auth.invite.signIn")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            {signupClosed ? null : (
              <Button
                fullWidth
                variant="secondary"
                onPress={() => void navigate(`/sign-up?invite=${encodeURIComponent(token)}`)}
              >
                {t("auth.invite.signUp")}
              </Button>
            )}
          </>
        )}
      </Card>
    </AuthFrame>
  );
}

/*
 * Row 20.27 (ADR 0014 §4) — `/custom-host?return&state&code_challenge` on the sign-in host. An
 * academy's custom domain sent the browser here (worker/custom-host.ts). Signed out: sign in and
 * come back. Signed in: identity mints a one-time code bound to the PKCE challenge — only for a
 * verified domain of an academy the person belongs to — and the browser returns to that host's
 * callback, whose Worker exchanges it for the host's own session. Any refusal reads the same.
 */
export function CustomHostPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const host = params.get("return") ?? "";
  const state = params.get("state") ?? "";
  const challenge = params.get("code_challenge") ?? "";
  const back = `/custom-host?${new URLSearchParams({ return: host, state, code_challenge: challenge })}`;
  const [failed, setFailed] = useState(false);
  const started = useRef(false);
  // The exchange ends in a redirect to the academy's own address: it must not finish after this
  // page was left (a station hold sends the page away), review S5.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // `safeNext` checks the request's shape; a malformed one is refused like a foreign host.
    if (safeNext(back) !== back) return setFailed(true);
    void (async () => {
      // No console `me` here (the sign-in host has no academy): ask identity directly.
      if (!(await identity.session().catch(() => null))) {
        void navigate(`/sign-in?next=${encodeURIComponent(back)}`, { replace: true });
        return;
      }
      try {
        const { code } = await identity.authorizeCustomHost({ host, codeChallenge: challenge });
        if (!mounted.current) return;
        window.location.replace(
          `https://${host}/auth/callback?${new URLSearchParams({ code, state })}`,
        );
      } catch {
        setFailed(true);
      }
    })();
  }, [back, host, state, challenge, navigate]);

  return (
    <AuthFrame context="signin" docTitle={t("auth.customHost.docTitle")}>
      <Card className="space-y-4 p-5" data-testid="custom-host">
        {failed ? (
          <>
            <p className="type-small" role="alert">
              {t("auth.customHost.notFound")}
            </p>
            <Button fullWidth onPress={() => window.location.assign("/")}>
              {t("auth.customHost.goToApp")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {t("auth.customHost.opening")}
            </p>
          </div>
        )}
      </Card>
    </AuthFrame>
  );
}

/*
 * Row 4.39 — "Open in console" from the mobile app (spec 054 OD-4). `/handoff#token=…&to=…`
 * redeems the one-time token for this browser's session cookie, then loads the record with a
 * full page load so the console starts from the new session. A used or expired token, or a
 * browser signed in as someone else, still lands on the path: the current session, or sign-in
 * (which keeps the path), takes it from there.
 */
export function HandoffPage() {
  const { t } = useI18n();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const { token, to } = readHandoff(window.location.hash);
    // The token leaves the address bar and history before anything else.
    window.history.replaceState(null, "", window.location.pathname);
    const go = () => window.location.replace(to);
    if (!token) return go();
    void identity.redeemConsoleHandoff(token).then(go, go);
  }, []);
  return (
    <AuthFrame context="signin" docTitle={t("auth.handoff.docTitle")}>
      <Card className="flex-row items-center gap-3 p-5" data-testid="console-handoff">
        <Spinner size="sm" />
        <p className="type-small" role="status">
          {t("auth.handoff.opening")}
        </p>
      </Card>
    </AuthFrame>
  );
}
