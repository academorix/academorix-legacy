import {
  useApi,
  useMe,
  useAcceptStaffInvite,
  useExchangeStaffInvite,
  usePendingStaffInvite,
  useSignupAvailability,
  useSwitchTenant,
} from "@academorix/api/react";
import type { IdentitySession } from "@academorix/identity";
import { ArrowRight, Check, Clock } from "@gravity-ui/icons";
import { Button, Card, Chip, Link, ProgressBar, Spinner } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { authErrors } from "@/components/auth/field-errors";
import { useAuthAcademy } from "@/functions/auth-branding.function";
import { useAuthRealm } from "@/functions/auth-realm.function";
import {
  expiredSessionEmail,
  safeNext,
  useConsoleSession,
} from "@/components/console-session/console-session";
import { formatDateTime, formatTime } from "@/components/dashboard/datetime";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { readHandoff } from "@/functions/console-handoff.function";
import { safeReturnOrigin } from "@/functions/sign-in-realm.function";
import { CONSOLE_APEX } from "@/functions/workspace-host.function";
import {
  dropHeldInvite,
  forgetInvite,
  heldInvite,
  holdInvite,
  INVITE_PATH,
  rememberInvite,
  setInviteAcademySlug,
} from "@/functions/invite-flow.function";

/*
 * Spec 044 Requirement 9 — where a session ends:
 *
 *   /session-expired?next=…  the session expired or was revoked mid-use. "Sign in again" opens
 *                            sign-in with the email kept (router state, never the URL) and the
 *                            path the person was on, so they land back there (9.1).
 *
 * "Sign out" has no page of its own (owner test, 27 Nov 2026; ui.md 5g.8): the session, the cached
 * `me` and the query cache are cleared (9.4) and the person lands on sign-in, which says "Signed out"
 * in a toast. The old `/signed-out` address redirects there (app/router.tsx).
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

/**
 * `/invite/accept` — a staff invite (ACA-2144). The emailed link (`/i/<code>`, or an older
 * `?token=` link) was read once at boot and taken out of the address bar (lib/invite-flow.ts);
 * here one press exchanges it for an httpOnly pending-invite cookie, and from then on the
 * server reads the invite from that cookie. The press is deliberate: a mail scanner that opens
 * links can't spend the single-use code. The academy's name and brand come from the server's
 * answer. Signed out: sign in (or create the account) and come back here; `next` is the bare
 * path, never the invite. Signed in: accept — the server checks that the account's email is the
 * invited one and answers the same "not found" for every other failure.
 */
export function InviteAcceptPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  // Read once: the link's code (memory only) until it is exchanged.
  const [link, setLink] = useState(heldInvite);
  const pending = usePendingStaffInvite();
  const open = useExchangeStaffInvite();
  const accept = useAcceptStaffInvite();
  // Invite-only sign-up: the invitee's account already exists (created with the invite), so they
  // sign in with a link to the invited address; "Create an account" would only hit a closed page.
  const signupClosed = useSignupAvailability().data?.open === false;
  const enter = useSwitchTenant();
  const invite = pending.data?.pending ? pending.data : null;
  setInviteAcademySlug(invite?.academy?.slug ?? null);
  const academy = useAuthAcademy();
  // A brand-new invitee's session has no academy (no console `me`): ask identity directly.
  const session = useQuery({
    queryKey: ["invite-accept", "session"],
    queryFn: () => identity.session().catch(() => null),
    staleTime: 0,
  });
  const signedIn = Boolean(session.data);
  const [error, setError] = useState<string | null>(null);
  const [verifyPending, setVerifyPending] = useState(false);
  // Signing in comes back to the bare page; the browser's cookie carries the invite.
  const target = `/sign-in?next=${encodeURIComponent(INVITE_PATH)}`;
  const name = invite?.academy?.name ?? academy?.name ?? t("auth.invite.thisAcademy");

  // Kept while they sign in or create an account, so every way back lands here.
  useEffect(() => {
    if (link || invite) rememberInvite();
  }, [link, invite]);

  const refused = (err: unknown) => {
    const m = authErrors(err, "invite");
    const key = m.fields.invite ?? m.form ?? "auth.invite.error";
    setError(t.dynamic(key, key));
  };

  const onOpen = () => {
    if (!link) return;
    setError(null);
    open.mutate(link, {
      onSuccess: async () => {
        // The cookie is set: read the opened invite before letting go of the link.
        await pending.refetch();
        dropHeldInvite();
        setLink(null);
      },
      onError: async (err) => {
        // Spent: maybe by this browser a moment ago (a second click on the email link).
        dropHeldInvite();
        setLink(null);
        const again = await pending.refetch();
        if (!again.data?.pending) {
          forgetInvite();
          refused(err);
        }
      },
    });
  };

  const onAccept = () => {
    setError(null);
    accept.mutate(
      {},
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
          forgetInvite();
          refused(err);
        },
      },
    );
  };

  // Nothing to show yet: the first pending read.
  const loading = !link && !invite && !error && (pending.isPending || pending.isFetching);
  // No link in memory and no opened invite in this browser: a reload before opening, a spent or
  // expired link, or a page opened by hand.
  const gone = !link && !invite && !loading && !verifyPending;

  return (
    <AuthFrame context="signin" docTitle={t("auth.invite.docTitle")}>
      <Card className="space-y-4 p-5" data-testid="invite-accept">
        <div className="space-y-1">
          <h1 className="type-h3">
            {link && !invite
              ? t("auth.invite.openTitle")
              : gone
                ? t("auth.invite.goneTitle")
                : t("auth.invite.title", { name })}
          </h1>
          {gone && error ? null : (
            <p className="type-small text-muted">
              {verifyPending
                ? t("auth.invite.verifyEmail", { name })
                : link && !invite
                  ? t("auth.invite.openBody")
                  : gone
                    ? t("auth.invite.gone")
                    : signedIn
                      ? t("auth.invite.bodyIn")
                      : t(signupClosed ? "auth.invite.bodyOutClosed" : "auth.invite.bodyOut")}
            </p>
          )}
        </div>
        {error ? (
          <p className="type-small text-danger" data-testid="invite-error" role="alert">
            {error}
          </p>
        ) : null}
        {loading ? (
          <div className="flex justify-center py-2">
            <Spinner size="sm" aria-label={t("auth.invite.docTitle")} />
          </div>
        ) : null}
        {error || gone ? (
          // A dead end always has a way out.
          <Button fullWidth variant="secondary" onPress={() => window.location.assign("/")}>
            {t("auth.customHost.goToApp")}
          </Button>
        ) : null}
        {verifyPending || loading || gone ? null : link && !invite ? (
          <Button fullWidth isPending={open.isPending} onPress={onOpen} data-testid="invite-open">
            {t("auth.invite.open")}
            <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
        ) : signedIn ? (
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
                onPress={() => void navigate("/sign-up?invite=1")}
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

/**
 * `/i/<code>` reached inside the app (a pasted link while the console is open): hold the code in
 * memory and show the invite page at its bare path. A link opened from an email never renders
 * this: boot takes the code out of the address bar first (lib/invite-capture.ts).
 */
export function InviteLinkPage() {
  const { code } = useParams();
  const [to] = useState(() => {
    if (code) holdInvite({ code });
    return INVITE_PATH;
  });
  return <Navigate to={to} replace />;
}

/*
 * Row 20.27 (ADR 0014 §4) — `/custom-host?return&state&code_challenge` on the sign-in host. An
 * academy's custom domain sent the browser here (src/worker/custom-host.ts). Signed out: sign in and
 * come back. Signed in: identity mints a one-time code bound to the PKCE challenge — only for a
 * verified domain of an academy the person belongs to — and the browser returns to that host's
 * callback, whose Worker exchanges it for the host's own session. Any refusal reads the same.
 */
export function CustomHostPage() {
  const { t } = useI18n();
  const api = useApi();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // The realm behind the address (ADR 0056): the hand-off names it (board AuthRealmStates B).
  const { realm } = useAuthRealm();
  // "Cancel and go back" only to a host the server answered `found` for, or an academy's
  // `<slug>.<apex>`: never the raw `return` hint (lib/sign-in-realm.ts `safeReturnOrigin`).
  const cancelTo =
    realm.status === "found"
      ? safeReturnOrigin(realm.host, {
          apex: CONSOLE_APEX,
          verified: realm.checked ? [realm.host] : [],
        })
      : null;
  /** Who is being signed in (board AuthRealmStates B), when this host can say: never guessed. */
  const [signedInAs, setSignedInAs] = useState<string | null>(null);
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
    // oxlint-disable-next-line react/set-state-in-effect -- a malformed return address is refused the moment the page opens, once (auth: logic left as it is)
    if (safeNext(back) !== back) return setFailed(true);
    void (async () => {
      // Whether anyone is signed in is identity's answer: the sign-in host has no academy, so the
      // console's `me` may fail here and cannot decide it.
      if (!(await identity.session().catch(() => null))) {
        void navigate(`/sign-in?next=${encodeURIComponent(back)}`, { replace: true });
        return;
      }
      // The account's address, for "Signing you in as …"; the hand-off never waits for it, and when
      // `me` fails (no academy on this host) the row just stays hidden.
      void api.me().then(
        (me) => mounted.current && setSignedInAs(me.user.email),
        () => undefined,
      );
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
  }, [back, host, state, challenge, navigate, api]);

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
        ) : realm.status === "found" && realm.host && cancelTo ? (
          <>
            <div className="space-y-1">
              <h1 className="type-h3">{t("auth.realm.handoff.title")}</h1>
              <p className="type-small text-muted">
                {t("auth.realm.handoff.body", { name: realm.name, host: realm.host })}
              </p>
            </div>
            <ul className="space-y-2" data-testid="handoff-checks">
              {[
                { key: "from", label: t("auth.realm.handoff.openedFrom"), value: realm.host },
                ...(realm.checked
                  ? [{ key: "knows", label: t("auth.realm.handoff.knows", { name: realm.name }) }]
                  : []),
                ...(signedInAs
                  ? [{ key: "as", label: t("auth.realm.handoff.signingInAs"), value: signedInAs }]
                  : []),
              ].map((row) => (
                <li className="flex items-start gap-2 type-small" key={row.key}>
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                  <span className="min-w-0 break-words">
                    {row.label}
                    {"value" in row ? (
                      <>
                        {" "}
                        <bdi className="font-semibold" dir="ltr">
                          {row.value}
                        </bdi>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-3">
              <Spinner size="sm" />
              <p className="type-small" role="status">
                {t("auth.customHost.opening")}
              </p>
            </div>
            <p className="type-caption text-muted">{t("auth.realm.handoff.note")}</p>
            <Button fullWidth variant="secondary" onPress={() => window.location.assign(cancelTo)}>
              {t("auth.realm.handoff.cancel")}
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

/** How long the return page stays before it opens the academy: long enough to read who is in. */
const RETURN_HOLD_MS = 1600;

/** "Today at 08:42", or the date and time for an older sign-in. */
function signedInAtWords(iso: string, t: ReturnType<typeof useI18n>["t"]): string {
  const at = new Date(iso);
  return at.toDateString() === new Date().toDateString()
    ? t("auth.realm.return.todayAt", { time: formatTime(iso) })
    : formatDateTime(iso);
}

/*
 * Board AuthRealmStates C — `/auth/return` on an academy's custom domain. The hand-off is done
 * (src/worker/custom-host.ts set this host's own session): the page says who is signed in, how, and
 * that the session lives on this address only, then opens `next`. "Not you? Sign out" ends this
 * host's session before anything opens. Nothing here decides access: the academy's own pages ask
 * the server, as always.
 */
export function AuthReturnPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const me = useMe();
  const { signOut } = useConsoleSession();
  const { realm } = useAuthRealm();
  // This host's session, as identity reads it (how and when it was made); undefined while asked.
  const [session, setSession] = useState<IdentitySession | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void identity.session().then(
      (s) => live && setSession(s),
      () => live && setSession(null),
    );
    return () => {
      live = false;
    };
  }, []);
  const [leaving, setLeaving] = useState(false);
  const host = typeof window === "undefined" ? "" : window.location.host;
  const active = me.data?.memberships.find((m) => m.tenant.id === me.data?.activeTenantId);
  const academy = active?.tenant.name ?? (realm.status === "found" ? realm.name : "");
  const platformHost = active && CONSOLE_APEX ? `${active.tenant.slug}.${CONSOLE_APEX}` : null;
  const firstName = me.data?.user.firstName?.trim() ?? "";
  const method = session?.signInMethod ?? null;
  const signedInAt = session?.signedInAt ?? null;
  const ready = !me.isPending && session !== undefined;

  // Open the academy once the page has said who is in (and straight away when nobody is).
  useEffect(() => {
    if (!ready || leaving) return;
    const go = () => window.location.replace(next);
    if (!me.data) return go();
    const timer = window.setTimeout(go, RETURN_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [ready, leaving, me.data, next]);

  const rows = [
    { key: "address", label: t("auth.realm.return.address"), value: host, ltr: true },
    ...(method
      ? [
          {
            key: "method",
            label: t("auth.realm.return.method"),
            value: t.dynamic(`setting.option.signInMethod.${method}`, method),
            ltr: false,
          },
        ]
      : []),
    ...(signedInAt
      ? [
          {
            key: "when",
            label: t("auth.realm.return.when"),
            value: signedInAtWords(signedInAt, t),
            ltr: false,
          },
        ]
      : []),
  ];

  return (
    <AuthFrame context="signin" docTitle={t("auth.realm.return.docTitle")}>
      <Card className="space-y-5 p-5" data-testid="auth-return">
        <div className="space-y-2">
          <Chip color="success" size="sm" variant="soft">
            <Check aria-hidden className="size-3.5" />
            <Chip.Label>{t("auth.realm.return.signedIn")}</Chip.Label>
          </Chip>
          <h1 className="type-h3">
            {firstName
              ? t("auth.realm.return.title", { name: firstName })
              : t("auth.realm.return.titleNoName")}
          </h1>
          {academy ? (
            <p className="type-small text-muted" role="status">
              {t("auth.realm.return.opening", { name: academy })}
            </p>
          ) : null}
        </div>
        <ProgressBar
          aria-label={
            academy
              ? t("auth.realm.return.opening", { name: academy })
              : t("auth.customHost.opening")
          }
          isIndeterminate
          size="sm"
        >
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 type-small">
          {rows.map((row) => (
            <div className="contents" key={row.key}>
              <dt className="text-muted">{row.label}</dt>
              <dd className="min-w-0 break-words">
                {row.ltr ? (
                  <bdi className="font-mono" dir="ltr">
                    {row.value}
                  </bdi>
                ) : (
                  row.value
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="type-caption text-muted">
          {platformHost
            ? t("auth.realm.return.note", { host: platformHost })
            : t("auth.realm.return.noteNoHost")}
        </p>
        <p>
          <Link
            className="type-small"
            onPress={() => {
              setLeaving(true);
              void signOut();
            }}
          >
            {t("auth.realm.return.notYou")}
          </Link>
        </p>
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
