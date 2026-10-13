import { useAcceptStaffInvite, useSwitchTenant } from "@academorix/api/react";
import { ArrowRight, CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { authErrors } from "@/components/auth/field-errors";
import { useAuthAcademy } from "@/lib/auth-branding";
import { expiredSessionEmail, safeNext } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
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
        <span className="grid size-10 place-items-center rounded-full bg-warning-soft text-warning-soft-foreground">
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
        <span className="grid size-10 place-items-center rounded-full bg-success-soft text-success-soft-foreground">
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
              : t(signedIn ? "auth.invite.bodyIn" : "auth.invite.bodyOut")}
          </p>
        </div>
        {error ? (
          <p className="text-sm text-danger" data-testid="invite-error" role="alert">
            {error}
          </p>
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
            <Button
              fullWidth
              variant="secondary"
              onPress={() => void navigate(`/sign-up?invite=${encodeURIComponent(token)}`)}
            >
              {t("auth.invite.signUp")}
            </Button>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
