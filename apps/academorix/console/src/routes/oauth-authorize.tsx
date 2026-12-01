import { useOAuthConsent, useOAuthDecision, useSwitchTenant } from "@academorix/api/react";
import type { AiConnectorScope } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowRight, Clock, Shield, ShieldCheck } from "@gravity-ui/icons";
import { Button, Card, Label, Spinner, Switch } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { SelectField } from "@/components/dashboard/pickers/select-field";
import { Notice } from "@/components/platform";
import { stableCodeOf } from "@/components/platform/errors";
import { StatePage } from "@/components/platform/state-page";
import {
  ConfirmItsYou,
  forgetConfirmation,
  recentlyConfirmed,
} from "@/components/website/widgets/confirm-its-you";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import {
  confirmBeforeAllow,
  followableRedirect,
  forgetOAuthConnect,
  keptScopes,
  oauthAuthorizePath,
  oauthErrorView,
  oauthLifetime,
  oauthSignInPath,
  rememberOAuthConnect,
  ssoStartTarget,
  type OAuthPageView,
} from "@/functions/oauth-authorize";
import { encodeSsoNote, SSO_NOTE_KEY } from "@/functions/sign-in-realm";

/*
 * `/oauth/authorize?response_type=code&client_id=…` on the sign-in host (ACA-2714): the consent
 * screen of the OAuth authorization server, which is the connector grant screen (board AppConsent,
 * ui.md "Connecting an outside app"). An outside assistant (Claude, ChatGPT, Cursor, Codex) opened it.
 *
 *   signed out   the normal sign-in, every way, then back here (a family member has no console
 *                role: the tab is flagged so sign-in keeps their session for this page)
 *   consent      "<client> wants to work for you": its address (or "an app on this device"), the
 *                academy it will act in (the session's; switched here with the academy switcher,
 *                never a request field), what it may do (each scope a switch, all on), what it can
 *                never do, how long, and Allow / Cancel. Nothing is granted until Allow is pressed.
 *   closed       the academy has not switched outside assistants on, or nothing is offered to this
 *                account: one line and Cancel (which tells the app "access denied")
 *   errors       an unknown app or a redirect it never registered is never sent back to: the page
 *                says the link is not valid
 *   sign in again  (ACA-2715) the academy, or its organization, signs its people in through its
 *                identity provider ("Continue with Microsoft Entra ID", which keeps this request
 *                in the tab's sign-in note and comes back here), or wants a newer sign-in or
 *                another way ("Sign in again"); Cancel tells the app "access denied"
 *   confirm      (ACA-2715) a scope that lets the app act, or an academy that requires a second
 *                factor, asks "Confirm it's you" when Allow is pressed (passkey, authenticator,
 *                backup code or a code by email where the academy takes it); the server checks
 *                again and the page asks once more if it refuses (`identity_oauth_step_up_required`)
 *
 * The page hands the query string to the server exactly as it came; it trusts nothing in it.
 */

/** The message key of each scope the server knows: the area scopes (ACA-2716), then the v1 ones. */
const SCOPE_LABEL = {
  "family.read": "auth.oauth.scope.familyRead",
  "family.book": "auth.oauth.scope.familyBook",
  "schedule.read": "auth.oauth.scope.scheduleRead",
  "attendance.write": "auth.oauth.scope.attendanceWrite",
  "people.read": "auth.oauth.scope.peopleRead",
  "finance.read": "auth.oauth.scope.financeRead",
  "finance.remind": "auth.oauth.scope.financeRemind",
  "reports.read": "auth.oauth.scope.reportsRead",
  "drafts.write": "auth.oauth.scope.draftsWrite",
  "help.read": "auth.oauth.scope.helpRead",
  "billing.read": "auth.oauth.scope.billingRead",
  "bookings.with_confirmation": "auth.oauth.scope.bookings",
} satisfies Readonly<Record<AiConnectorScope, AcademorixMessageKey>>;

const scopeLabelKey = (scope: string): AcademorixMessageKey | null =>
  Object.entries(SCOPE_LABEL).find(([s]) => s === scope)?.[1] ?? null;

export default function OAuthAuthorizePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { status, me, signOut } = useConsoleSession();
  const [query] = useState(() => search);
  const ready = status === "ready" && me !== null;
  const consent = useOAuthConsent(ready ? query : null);
  const decide = useOAuthDecision();
  const switchTenant = useSwitchTenant();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Signed out: the normal sign-in, which comes back to this exact request.
  useEffect(() => {
    if (status !== "signed_out") return;
    const to = oauthSignInPath(query);
    if (!to) return;
    rememberOAuthConnect();
    void navigate(to, { replace: true });
  }, [status, query, navigate]);

  const data = consent.data ?? null;
  // The server's own redirect (an error for the app): followed at once, nothing to press.
  const serverRedirect = data?.outcome === "redirect" ? followableRedirect(data.redirectUrl) : null;
  useEffect(() => {
    if (!serverRedirect) return;
    forgetOAuthConnect();
    window.location.assign(serverRedirect);
  }, [serverRedirect]);

  const view: OAuthPageView =
    leaving || serverRedirect
      ? "returning"
      : status === "signed_out"
        ? oauthSignInPath(query)
          ? "sign_in"
          : "invalid"
        : !ready || consent.isPending
          ? "loading"
          : consent.isError
            ? oauthErrorView(stableCodeOf(consent.error))
            : data?.outcome === "closed"
              ? "closed"
              : data?.outcome === "sign_in"
                ? "sign_in_again"
                : data?.outcome === "consent"
                  ? "consent"
                  : "loading";

  const kept = useMemo(() => keptScopes(data?.scopes ?? [], off), [data, off]);
  const clientName = data?.client?.name ?? t("auth.oauth.thisApp");
  const academies = (me?.memberships ?? []).map((m) => ({ id: m.tenant.id, label: m.tenant.name }));

  async function answer(allow: boolean) {
    setFailed(null);
    if (allow && kept.length === 0) return setFailed(t("auth.oauth.chooseOne"));
    // A scope that acts (or an academy that requires a factor): confirm first, then send (ACA-2715).
    if (
      allow &&
      confirmBeforeAllow(data?.stepUp ?? null, data?.writeScopes ?? [], kept) &&
      !recentlyConfirmed()
    )
      return setConfirming(true);
    await send(allow);
  }

  async function send(allow: boolean) {
    setFailed(null);
    try {
      const { redirectUrl } = await decide.mutateAsync({
        query,
        allow,
        ...(allow ? { scopes: kept, academyId: data?.academy?.id ?? "" } : {}),
      });
      const to = followableRedirect(redirectUrl);
      if (!to) return setFailed(t("auth.oauth.error.failed"));
      forgetOAuthConnect();
      setLeaving(to);
      window.location.assign(to);
    } catch (e) {
      const code = stableCodeOf(e);
      // The server wants a fresh confirmation after all (the window ran out): ask again.
      if (code === "identity_oauth_step_up_required") {
        forgetConfirmation();
        return setConfirming(true);
      }
      // The academy's sign-in rules changed since the screen was drawn: read it again.
      if (code === "identity_oauth_sign_in_required") return void consent.refetch();
      // The session's academy changed in another tab: read the screen again so it names the
      // academy the grant would now be for; the person looks and presses Allow again.
      if (code === "identity_oauth_academy_changed") {
        setOff(new Set());
        void consent.refetch();
      }
      setFailed(
        code === "identity_oauth_scope_missing"
          ? t("auth.oauth.chooseOne")
          : code === "identity_oauth_academy_changed"
            ? t("auth.oauth.academyChanged")
            : code === "identity_oauth_off"
              ? t("auth.oauth.closed.switchOff", { academy: data?.academy?.name ?? "" })
              : t("auth.oauth.error.failed"),
      );
    }
  }

  async function changeAcademy(tenantId: string | null) {
    if (!tenantId || tenantId === data?.academy?.id) return;
    setFailed(null);
    setOff(new Set());
    try {
      await switchTenant.mutateAsync({ tenantId });
    } catch {
      setFailed(t("auth.oauth.error.failed"));
    }
  }

  async function anotherAccount() {
    rememberOAuthConnect();
    await signOut().catch(() => undefined);
  }

  /**
   * Through the academy's identity provider (ACA-2715): the tab's sign-in note keeps this request,
   * so `/sso/complete` opens it again once the provider's answer became a session here.
   */
  function goSso(startUrl: string) {
    const to = ssoStartTarget(startUrl);
    const next = oauthAuthorizePath(query);
    if (!to || !next) return setFailed(t("auth.oauth.error.failed"));
    try {
      sessionStorage.setItem(
        SSO_NOTE_KEY,
        encodeSsoNote({
          host: window.location.host,
          next,
          back: oauthSignInPath(query) ?? "/sign-in",
        }),
      );
    } catch {
      // storage blocked: the provider still signs in; the app's link starts the connection again
    }
    rememberOAuthConnect();
    window.location.assign(to);
  }

  const academyName = data?.academy?.name ?? "";
  const sso = data?.signIn?.sso ?? null;
  const lifetime = oauthLifetime(data ?? { expiresInDays: 90, expiresInHours: 90 * 24 });

  const errorTitle = t("auth.oauth.error.title");
  const errorBody =
    view === "invalid"
      ? t("auth.oauth.error.invalid")
      : view === "unreachable"
        ? t("auth.oauth.error.unreachable")
        : view === "region"
          ? t("auth.oauth.error.region")
          : t("auth.oauth.error.failed");

  return (
    <AuthFrame context="signin" docTitle={t("auth.oauth.docTitle")}>
      {view === "loading" || view === "sign_in" || view === "returning" ? (
        <Card className="p-5" data-testid="oauth-authorize" data-view={view}>
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {view === "returning"
                ? t("auth.oauth.returning", { client: clientName })
                : t("console.state.loading")}
            </p>
          </div>
        </Card>
      ) : view === "invalid" || view === "unreachable" || view === "region" || view === "failed" ? (
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="oauth-authorize-error"
          title={errorTitle}
          body={errorBody}
          actions={
            view === "unreachable" || view === "failed" ? (
              <Button variant="secondary" onPress={() => void consent.refetch()}>
                {t("auth.oauth.tryAgain")}
              </Button>
            ) : null
          }
        />
      ) : view === "sign_in_again" ? (
        <StatePage
          illustration="onboarding"
          level={1}
          testId="oauth-authorize-sign-in"
          title={t("auth.oauth.title", { client: clientName })}
          body={
            data?.signIn?.reason === "sso" && sso
              ? t("auth.oauth.signIn.sso", { academy: academyName, provider: sso.label })
              : data?.signIn?.reason === "session_ended"
                ? t("auth.oauth.signIn.ended", { academy: academyName })
                : t("auth.oauth.signIn.method", { academy: academyName })
          }
          actions={
            <>
              {sso ? (
                <Button onPress={() => goSso(sso.startUrl)}>
                  {t("auth.oauth.signIn.continueWith", { provider: sso.label })}
                  <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                </Button>
              ) : (
                <Button onPress={() => void anotherAccount()}>
                  {t("auth.oauth.signIn.again")}
                </Button>
              )}
              <Button
                isPending={decide.isPending}
                variant="secondary"
                onPress={() => void answer(false)}
              >
                {t("auth.oauth.cancel")}
              </Button>
            </>
          }
        >
          {failed ? (
            <p className="type-small text-danger" role="alert">
              {failed}
            </p>
          ) : null}
        </StatePage>
      ) : view === "closed" ? (
        <StatePage
          illustration="onboarding"
          level={1}
          testId="oauth-authorize-closed"
          title={t("auth.oauth.title", { client: clientName })}
          body={
            data?.closedReason === "switch_off"
              ? t("auth.oauth.closed.switchOff", { academy: data.academy?.name ?? "" })
              : t("auth.oauth.closed.notOffered", { academy: data?.academy?.name ?? "" })
          }
          actions={
            <Button
              isPending={decide.isPending}
              variant="secondary"
              onPress={() => void answer(false)}
            >
              {t("auth.oauth.cancel")}
            </Button>
          }
        />
      ) : (
        <Card className="space-y-5 p-5" data-testid="oauth-authorize" data-view="consent">
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-control bg-surface-secondary type-h3"
            >
              {clientName.trim().charAt(0).toUpperCase() || "?"}
            </span>
            <div className="min-w-0 space-y-1">
              <h1 className="type-h3 text-pretty">
                {t("auth.oauth.title", { client: clientName })}
              </h1>
              <p className="type-small text-muted text-pretty">
                {data?.client?.domain ? (
                  <>
                    {t("auth.oauth.backTo")}{" "}
                    <bdi className="font-semibold text-foreground" dir="ltr">
                      {data.client.domain}
                    </bdi>
                  </>
                ) : (
                  t("auth.oauth.backToDevice")
                )}
              </p>
            </div>
          </div>

          {data?.client?.kind === "dynamic" ? (
            <Notice kind="warning">{t("auth.oauth.unreviewed")}</Notice>
          ) : null}

          <section aria-labelledby="oauth-where" className="space-y-2">
            <h2 className="type-caption text-muted uppercase" id="oauth-where">
              {t("auth.oauth.whereTitle")}
            </h2>
            {academies.length > 1 ? (
              <SelectField
                isDisabled={switchTenant.isPending || decide.isPending}
                label={t("auth.oauth.academy")}
                options={academies}
                value={data?.academy?.id ?? null}
                onChange={(id) => void changeAcademy(id)}
              />
            ) : (
              <dl>
                <dt className="type-caption text-muted">{t("auth.oauth.academy")}</dt>
                <dd className="type-small font-semibold">{data?.academy?.name}</dd>
              </dl>
            )}
          </section>

          <section aria-labelledby="oauth-can" className="space-y-3">
            <h2 className="type-caption text-muted uppercase" id="oauth-can">
              {t("auth.oauth.canTitle")}
            </h2>
            <ul className="space-y-1">
              {(data?.scopes ?? []).map((scope) => {
                const key = scopeLabelKey(scope);
                const label = key ? t(key) : scope;
                return (
                  <li key={scope} className="flex min-h-11 items-center">
                    <Switch
                      isDisabled={decide.isPending}
                      isSelected={!off.has(scope)}
                      onChange={(on) =>
                        setOff((prev) => {
                          const next = new Set(prev);
                          if (on) next.delete(scope);
                          else next.add(scope);
                          return next;
                        })
                      }
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        <Label className="type-small">{label}</Label>
                      </Switch.Content>
                    </Switch>
                  </li>
                );
              })}
            </ul>
            <Notice icon={Shield} kind="info" title={t("auth.oauth.never")}>
              {t("auth.oauth.neverMore")}
            </Notice>
          </section>

          <dl className="flex items-start gap-2">
            <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <div>
              <dt className="sr-only">{t("auth.oauth.howLong")}</dt>
              <dd className="type-small text-muted text-pretty">
                {lifetime.unit === "hours"
                  ? t("auth.oauth.howLongHours", { hours: lifetime.count })
                  : t("auth.oauth.howLongValue", { days: lifetime.count })}
              </dd>
              {data?.replaces ? (
                <dd className="type-small text-muted text-pretty">
                  {t("auth.oauth.replaces", { client: clientName })}
                </dd>
              ) : null}
            </div>
          </dl>

          <dl className="space-y-1">
            <dt className="type-caption text-muted">{t("auth.oauth.account")}</dt>
            <dd className="type-small font-semibold">
              {`${me?.user.firstName ?? ""} ${me?.user.lastName ?? ""}`.trim()}
            </dd>
          </dl>

          {data?.stepUp && data.stepUp.needed !== "never" ? (
            <Notice icon={ShieldCheck} kind="info">
              {data.stepUp.needed === "always"
                ? t("auth.oauth.stepUp.always", { academy: academyName })
                : t("auth.oauth.stepUp.writes")}
              {data.stepUp.strong ? ` ${t("auth.oauth.stepUp.strong")}` : null}
            </Notice>
          ) : null}

          {failed ? (
            <p className="type-small text-danger" role="alert">
              {failed}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              isDisabled={decide.isPending}
              variant="secondary"
              onPress={() => void answer(false)}
            >
              {t("auth.oauth.cancel")}
            </Button>
            <Button
              data-testid="oauth-authorize-allow"
              isDisabled={kept.length === 0}
              isPending={decide.isPending}
              onPress={() => void answer(true)}
            >
              {t("auth.oauth.allow")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          </div>
          <Button
            fullWidth
            isDisabled={decide.isPending}
            variant="ghost"
            onPress={() => void anotherAccount()}
          >
            {t("auth.oauth.anotherAccount")}
          </Button>
        </Card>
      )}
      <ConfirmItsYou
        detail={academyName}
        isOpen={confirming}
        what={t("auth.oauth.stepUp.what", { client: clientName })}
        why={t("auth.oauth.stepUp.why", { academy: academyName })}
        onCancel={() => setConfirming(false)}
        onConfirmed={() => {
          setConfirming(false);
          void send(true);
        }}
      />
    </AuthFrame>
  );
}
