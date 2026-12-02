import { isIdentityError, type AuthorityInvitationLookup } from "@academorix/identity";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { useConsoleSession } from "@/components/console-session/console-session";
import { formatDate } from "@/components/dashboard/format";
import { useI18n, useTn } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { StatePage } from "@/components/platform/state-page";
import {
  authorityInviteContinueUrl,
  authorityInviteRefusal,
  authorityInviteReturnFrom,
  authorityInviteSignInPath,
  authorityInviteTokenFrom,
  authorityInviteView,
  forgetAuthorityInvite,
  rememberAuthorityInvite,
  type AuthorityInviteLookup,
  type AuthorityInvitePhase,
} from "@/functions/authority-invite";
import { useAuthRealm } from "@/functions/auth-realm";
import { identity } from "@/functions/identity.function";
import { credentialSearch, dropCredential } from "@/functions/link-credentials";

/*
 * `/authority-invite#token=…` (the emailed Oversight invitation) and
 * `/authority-invitation?return=<host>#token=…` (the Oversight Worker's hand-off), ACA-2998 F22. The
 * rules are functions/authority-invite.ts; the server decides everything (the lookup is public,
 * `POST /authority/invitations/accept` needs this account's own sign-in, the invited address and
 * a single use):
 *
 *   loading     the invitation and the session are being asked
 *   sign_in     what the invitation is for, then the normal sign-in, which comes back here
 *   ask         Accept invitation; nothing is sent until it is pressed
 *   done        the account joined: on to the authority's own address when the server knows it
 *   expired / used / unknown / invalid / unusable / failed   one plain page and who to ask
 *
 * Public route like sign-in (a full page outside the console's gate): the invited person has no
 * console role and may have no academy. The token is held since boot (link-credentials.ts), never in
 * the address, and is sent in a request body only (ACA-2952).
 */

/** The lookup's state for the view: the server's, or `failed` when it could not be asked. */
type Looked = AuthorityInvitationLookup | "failed" | null;

const stateOf = (l: Looked): AuthorityInviteLookup => (l === null || l === "failed" ? l : l.state);

/** The words of each closed page: its title and its line (the missing or malformed link reads as unknown). */
const CLOSED = {
  invalid: {
    title: "auth.authorityInvite.unknown.title",
    body: "auth.authorityInvite.unknown.body",
  },
  unknown: {
    title: "auth.authorityInvite.unknown.title",
    body: "auth.authorityInvite.unknown.body",
  },
  expired: {
    title: "auth.authorityInvite.expired.title",
    body: "auth.authorityInvite.expired.body",
  },
  used: { title: "auth.authorityInvite.used.title", body: "auth.authorityInvite.used.body" },
  unusable: {
    title: "auth.authorityInvite.unusable.title",
    body: "auth.authorityInvite.unusable.body",
  },
} as const;

/** The Oversight invitation page (see the header). */
export default function AuthorityInvitePage() {
  const { t } = useI18n();
  const tn = useTn();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { signOut } = useConsoleSession();
  // ACA-2952: the token was taken out of the fragment at boot and is held for this page.
  const [token] = useState(() => authorityInviteTokenFrom(credentialSearch(pathname, search)));
  const returnHost = authorityInviteReturnFrom(search);
  // The authority's own realm: the hand-off goes on only to an address the server knows as one.
  const { realm } = useAuthRealm(returnHost);
  const continueUrl = authorityInviteContinueUrl(returnHost, realm);
  const [looked, setLooked] = useState<Looked>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<AuthorityInvitePhase>("idle");
  const [joined, setJoined] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signInPath = authorityInviteSignInPath(pathname, returnHost);

  // What the invitation is for (public: no session needed, the token in the body). Returns the
  // function that ignores a late answer, for the effect's cleanup.
  const ask = useCallback(() => {
    if (!token) return () => undefined;
    let live = true;
    identity.authorityInvitation(token).then(
      (answer) => live && setLooked(answer),
      () => live && setLooked("failed"),
    );
    return () => {
      live = false;
    };
  }, [token]);
  useEffect(() => ask(), [ask]);

  // Whether anyone is signed in here: identity's answer (this host has no academy, so the console's
  // `me` cannot decide it, and an invited person has no console role).
  useEffect(() => {
    let live = true;
    identity.session().then(
      (session) => live && setSignedIn(session !== null),
      () => live && setSignedIn(false),
    );
    return () => {
      live = false;
    };
  }, []);

  // Accepted, and the authority's address is known: straight on to its own sign-in.
  useEffect(() => {
    if (phase === "done" && continueUrl) window.location.replace(continueUrl);
  }, [phase, continueUrl]);

  const goSignIn = useCallback(() => {
    rememberAuthorityInvite();
    void navigate(signInPath, { replace: true });
  }, [navigate, signInPath]);

  async function accept() {
    if (!token) return;
    setBusy(true);
    try {
      const answer = await identity.acceptAuthorityInvitation(token);
      dropCredential(pathname);
      forgetAuthorityInvite();
      setJoined(answer.authority.name);
      setPhase("done");
    } catch (e) {
      const refusal = authorityInviteRefusal(isIdentityError(e) ? e.code : null);
      if (refusal === "sign_in") goSignIn();
      else if (refusal === "unusable") setPhase("unusable");
      else notify.apiError(e);
    } finally {
      setBusy(false);
    }
  }

  /** A wrong account: end this session and sign in as the invited address (the token stays held). */
  async function switchAccount() {
    await signOut().catch(() => undefined);
    goSignIn();
  }

  const view = authorityInviteView({
    token,
    lookup: stateOf(looked),
    signedIn,
    phase,
  });
  const authority = looked && looked !== "failed" ? (looked.authority?.name ?? "") : "";
  const ends =
    looked && looked !== "failed" && looked.expiresAt ? formatDate(looked.expiresAt) : "";

  return (
    <AuthFrame
      context="signin"
      docTitle={t("auth.authorityInvite.docTitle")}
      realmHost={returnHost}
    >
      {view === "loading" ? (
        <Card className="p-5" data-testid="authority-invite" data-view="loading">
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {t("console.state.loading")}
            </p>
          </div>
        </Card>
      ) : view === "sign_in" || view === "ask" ? (
        <Card className="space-y-4 p-5" data-testid="authority-invite" data-view={view}>
          <span className="grid size-10 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
            <ShieldCheck aria-hidden className="size-5" />
          </span>
          <div className="space-y-1">
            <h1 className="type-h3">{t("auth.authorityInvite.title", { authority })}</h1>
            <p className="type-small text-pretty text-muted">
              {t("auth.authorityInvite.body", {
                domain: looked && looked !== "failed" ? (looked.emailDomain ?? "") : "",
                date: ends,
              })}
            </p>
          </div>
          {view === "ask" ? (
            <div className="flex flex-col gap-2">
              <Button
                fullWidth
                data-testid="authority-invite-accept"
                isPending={busy}
                onPress={() => void accept()}
              >
                {tn("auth.authorityInvite.accept")}
              </Button>
              <Button
                fullWidth
                isDisabled={busy}
                variant="ghost"
                onPress={() => void switchAccount()}
              >
                {t("auth.authorityInvite.otherAccount")}
              </Button>
            </div>
          ) : (
            <Button fullWidth data-testid="authority-invite-sign-in" onPress={goSignIn}>
              {t("auth.authorityInvite.signIn")}
            </Button>
          )}
        </Card>
      ) : view === "done" ? (
        <StatePage
          illustration="security"
          level={1}
          role="status"
          testId="authority-invite-done"
          title={t("auth.authorityInvite.done.title", { authority: joined ?? authority })}
          body={t("auth.authorityInvite.done.body")}
          actions={
            continueUrl ? (
              <Button fullWidth onPress={() => window.location.assign(continueUrl)}>
                {t("auth.authorityInvite.done.action")}
              </Button>
            ) : undefined
          }
        />
      ) : view === "failed" ? (
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="authority-invite-closed"
          title={t("auth.authorityInvite.failed.title")}
          body={t("auth.wasntMe.failed")}
          actions={
            <Button
              fullWidth
              variant="secondary"
              onPress={() => {
                setLooked(null);
                ask();
              }}
            >
              {t("auth.authorityInvite.retry")}
            </Button>
          }
        />
      ) : (
        // invalid, unknown, expired, used, unusable: one plain page, the same shape for each.
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="authority-invite-closed"
          title={t(CLOSED[view].title)}
          body={t(CLOSED[view].body, { authority, date: ends })}
          actions={
            view === "unusable" ? (
              <Button fullWidth variant="secondary" onPress={() => void switchAccount()}>
                {t("auth.authorityInvite.otherAccount")}
              </Button>
            ) : undefined
          }
        />
      )}
    </AuthFrame>
  );
}
