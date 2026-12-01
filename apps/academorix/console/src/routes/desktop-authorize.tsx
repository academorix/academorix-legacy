import { useConfirmSecondFactor } from "@academorix/api/react";
import { ArrowRight, CircleCheck } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, Spinner, TextField } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { appScheme, desktopOs } from "@/functions/app-promo.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import {
  authorizePath,
  authorizeRefusal,
  authorizeView,
  callbackScheme,
  desktopCallbackUrl,
  parseAuthorizeRequest,
} from "@/functions/desktop-browser-sign-in.function";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";

/*
 * `/desktop/authorize?state=…&code_challenge=…&code_challenge_method=S256` (backlog 3D.4): the
 * browser half of the desktop app's sign-in. The app opened this page in the system browser.
 *
 *   signed out   the normal sign-in, every method, then back here
 *   signed in    who and which academy will be used in the app, with Continue and "Use another
 *                account". Nothing is minted until Continue is pressed: a link someone sent
 *                must never sign an app in by itself.
 *   Continue     identity mints a one-time code bound to this session, the app's PKCE challenge
 *                and its state, and the page opens `academorix://auth/callback?code=…&state=…`
 *                (`academorix-staging://` on staging), the one fixed address a code is ever
 *                sent to: the one the server bound the code to and named (ACA-2854), with a
 *                button as the fallback
 *
 * The server asks for a recent sign-in, and for a second factor where the account has one: the
 * page then asks to sign in again, or for a code. The page never sees a session token.
 */
export default function DesktopAuthorizePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { status, me, signOut } = useConsoleSession();
  const stepUp = useConfirmSecondFactor();
  const [request] = useState(() => parseAuthorizeRequest(search));
  const [phase, setPhase] = useState<"idle" | "second_factor" | "sign_in_again" | "opened">("idle");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const view = authorizeView({ request, status, phase });
  const os = desktopOs();
  const title = os ? t("auth.desktop.title", { platform: os }) : t("auth.desktop.titleGeneric");

  // Signed out: the normal sign-in, which comes back to this exact request.
  useEffect(() => {
    if (view === "sign_in" && request)
      void navigate(`/sign-in?next=${encodeURIComponent(authorizePath(request))}`, {
        replace: true,
      });
  }, [view, request, navigate]);

  async function authorize() {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      // S256 is the only method (ACA-2854). The server binds the code to its environment's app
      // callback and names it; an older server names none, and the build's own scheme is used.
      const minted = await identity.authorizeDesktop({ ...request, codeChallengeMethod: "S256" });
      const scheme = callbackScheme(minted.redirectUri) ?? appScheme();
      const url = desktopCallbackUrl({ code: minted.code, state: request.state }, scheme);
      if (!url) throw new Error("unexpected code");
      setLink(url);
      setPhase("opened");
      // The browser asks before opening the app; the button on the next screen is the fallback.
      window.location.assign(url);
    } catch (e) {
      const refusal = authorizeRefusal(e);
      if (refusal === "second_factor") setPhase("second_factor");
      else if (refusal === "sign_in_again") setPhase("sign_in_again");
      else
        setError(
          t(refusal === "rate_limited" ? "auth.desktop.rateLimited" : "auth.desktop.failed"),
        );
    } finally {
      setBusy(false);
    }
  }

  async function confirmFactor() {
    const value = code.trim();
    if (!value) return setError(t("auth.twoFactor.empty"));
    setBusy(true);
    setError(null);
    try {
      await stepUp.mutateAsync({ code: value });
    } catch {
      setBusy(false);
      return setError(t("auth.twoFactor.invalid"));
    }
    setCode("");
    setPhase("idle");
    await authorize();
  }

  /** Ends this browser's session; the effect above then opens sign-in for the same request. */
  async function switchAccount() {
    setBusy(true);
    setError(null);
    await signOut().catch(() => undefined);
    setPhase("idle");
    setBusy(false);
  }

  const academy = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name;

  return (
    <AuthFrame context="signin" docTitle={t("auth.desktop.docTitle")}>
      <div className="space-y-2">
        <h1 className="type-title text-[28px] leading-none italic">{title}</h1>
      </div>
      <Card className="space-y-4 p-5" data-testid="desktop-authorize" data-view={view}>
        {view === "invalid" ? (
          <p className="type-small" role="alert">
            {t("auth.desktop.invalid")}
          </p>
        ) : view === "loading" || view === "sign_in" ? (
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {t("console.state.loading")}
            </p>
          </div>
        ) : view === "opened" ? (
          <>
            <span className="grid size-10 place-items-center rounded-control bg-success-soft text-success-soft-foreground">
              <CircleCheck aria-hidden className="size-5" />
            </span>
            <div className="space-y-1">
              <h2 className="type-h3">{t("auth.desktop.opened.title")}</h2>
              <p className="type-small text-pretty text-muted">{t("auth.desktop.opened.body")}</p>
            </div>
            <Button
              fullWidth
              data-testid="desktop-authorize-open"
              onPress={() => link && window.location.assign(link)}
            >
              {t("auth.desktop.opened.action")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          </>
        ) : view === "sign_in_again" ? (
          <>
            <div className="space-y-1">
              <h2 className="type-h3">{t("auth.desktop.again.title")}</h2>
              <p className="type-small text-pretty text-muted">{t("auth.desktop.again.body")}</p>
            </div>
            <Button fullWidth isPending={busy} onPress={() => void switchAccount()}>
              {t("auth.sessionExpired.signIn")}
            </Button>
          </>
        ) : view === "second_factor" ? (
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void confirmFactor();
            }}
          >
            <div className="space-y-1">
              <h2 className="type-h3">{t("auth.twoFactor.title")}</h2>
              <p className="type-small text-pretty text-muted">{t("auth.desktop.factor.body")}</p>
            </div>
            <TextField
              fullWidth
              isInvalid={Boolean(error)}
              name="code"
              value={code}
              onChange={(v) => {
                setCode(v);
                setError(null);
              }}
            >
              <Label>{t("auth.twoFactor.code")}</Label>
              <Input autoComplete="one-time-code" dir="ltr" maxLength={64} />
              <FieldError>{error}</FieldError>
            </TextField>
            <Button fullWidth isPending={busy} type="submit">
              {t("auth.twoFactor.verify")}
            </Button>
          </form>
        ) : !me ? (
          // Signed in, but not an account the console (and so the app) can open.
          <>
            <p className="type-small" role="alert">
              {t("auth.desktop.failed")}
            </p>
            <Button
              fullWidth
              isPending={busy}
              variant="secondary"
              onPress={() => void switchAccount()}
            >
              {t("auth.desktop.another")}
            </Button>
          </>
        ) : (
          <>
            <p className="type-small text-pretty text-muted">{t("auth.desktop.body")}</p>
            <dl className="space-y-3">
              <div>
                <dt className="type-caption text-muted">{t("auth.desktop.account")}</dt>
                <dd className="type-small font-semibold">
                  {`${me.user.firstName} ${me.user.lastName}`.trim()}
                </dd>
                <dd className="type-small text-muted" dir="ltr">
                  {me.user.email}
                </dd>
              </div>
              {academy ? (
                <div>
                  <dt className="type-caption text-muted">{t("auth.desktop.academy")}</dt>
                  <dd className="type-small font-semibold">{academy}</dd>
                </div>
              ) : null}
            </dl>
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <Button
              fullWidth
              data-testid="desktop-authorize-continue"
              isPending={busy}
              onPress={() => void authorize()}
            >
              {t("auth.signIn.continue")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Button
              fullWidth
              isDisabled={busy}
              variant="ghost"
              onPress={() => void switchAccount()}
            >
              {t("auth.desktop.another")}
            </Button>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
