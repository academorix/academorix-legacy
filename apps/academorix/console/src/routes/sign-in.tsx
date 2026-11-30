import { isApiError } from "@academorix/api";
import { useTrack } from "@academorix/analytics/react";
import { themingKeys, useApi, useFlag, useSignupAvailability } from "@academorix/api/react";
import {
  isIdentityError,
  isUaePassSop1Error,
  routeLookup,
  uaePassAuthorizationParams,
  validateTenantSwitch,
  type SignInMethod,
  type SocialProvider,
} from "@academorix/identity";
import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { authErrors } from "@/components/auth/field-errors";
import {
  GOOGLE_CLIENT_ID,
  GoogleOneTapHost,
  useGoogleOneTap,
} from "@/components/auth/google-one-tap";
import { ChooseAcademyStep, FindAcademyStep } from "@/components/auth/sign-in/academy-steps";
import { CodeStep } from "@/components/auth/sign-in/code-step";
import { EmailStep } from "@/components/auth/sign-in/email-step";
import { FactorStep } from "@/components/auth/sign-in/factor-step";
import { MethodStep } from "@/components/auth/sign-in/method-step";
import {
  afterCodeSignIn,
  afterLookup,
  codeComplete,
  codeFailure,
  methodPlan,
  passkeyCancelled,
  type Chosen,
  type Step,
} from "@/components/auth/sign-in/model";
import { PasskeyOffer, passkeyOfferDue } from "@/components/auth/sign-in/passkey-offer";
import { notify } from "@/components/platform/notify";
import type { CodeStatus } from "@/components/platform";
import {
  clearDeviceStationSignOutNote,
  deviceStationSignOutNote,
} from "@/functions/kiosk-guard.function";
import { isDesktop } from "@/functions/desktop-env.function";
import { academyThemeInput } from "@/functions/academy-theme.function";
import { useAuthAcademy } from "@/functions/auth-branding.function";
import {
  safeNext,
  useConsoleSession,
  type ConsoleSignIn,
} from "@/components/console-session/console-session";
import { holdsConsoleSession, takeSignedOutNote } from "@/functions/session-status.function";
import { useTheme } from "@/components/theme/theme";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { turnstileMode, turnstileRefusalCode } from "@/functions/turnstile.function";
import { isNetworkFailure } from "@/functions/network-error.function";
import { pendingInvite } from "@/functions/invite-flow.function";
import { markUaePassSession } from "@/functions/uae-pass-session.function";
import {
  lookupWorkspaces,
  markWorkspaceActive,
  type Workspace,
} from "@/functions/workspace-directory.function";
import {
  afterSignInUrl,
  currentCustomDomainHint,
  currentWorkspaceHint,
} from "@/functions/workspace-host.function";
import { TurnstileField } from "@/components/signup/turnstile-field";

// Desktop app only: its screen and its words load with it.
const DesktopBrowserSignIn = __DESKTOP__
  ? lazy(() => import("@/components/auth/desktop-browser-sign-in"))
  : null;

// Dev tools (development, staging and preview builds; never production): the seed accounts'
// drawer. The import sits behind `__DEV_TOOLS__`, which vite.config.ts defines as `false` in a
// production build, so that bundle holds neither the drawer nor its strings
// (`scripts/__tests__/dev-tools-guard.test.mjs`, `scripts/no-dev-tools-in-prod.mjs`).
const DevTools = __DEV_TOOLS__ ? lazy(() => import("@/components/dev/dev-tools-drawer")) : null;

/*
 * Workspace-style sign-in (identifier first), in the Auth Frame (spec 044). Each step is a
 * component in `components/auth/sign-in/`; this page holds the state and the calls.
 *   1. email      → look up the methods (and academies, where disclosed); the answer never says
 *                   whether an account exists: every address moves on
 *   2. workspace  → pick one (skipped with exactly one, or when the subdomain /
 *                   `?workspace=` hint names one you belong to)
 *   3. method     → "Email me a link and a code" · password (a normal option, always) · passkey ·
 *                   Google / Apple where configured · UAE PASS where switched on
 *   3b. code      → the emailed six digits (10 minutes, 5 tries, only in this browser), or the
 *                   link, whose page signs in with a button (ACA-2199). ACA-1259.
 *   4. two-factor → a TOTP or a backup code, when the account has two-step verification on
 *   5. session    → the active tenant comes from the SESSION after a membership check,
 *                   never from the host; then back to `?next=`.
 *
 * Every step goes through `@academorix/identity` (`lookup` → `routeLookup` → `signIn*`, Better
 * Auth). The live lookup never discloses an account's academies (no enumeration). "This account
 * uses the mobile app" is said only after a successful sign-in.
 *
 * Local development only: the dev seed's accounts live in the Dev tools drawer.
 */

/**
 * The desktop app's window is not a web origin: a passkey fails in it (NotAllowedError), a
 * provider's page and an emailed link finish in the browser, and the API's session cookie
 * cannot belong to it, so no method can finish in the window. The app therefore never shows
 * this page's methods at any step: its one action is "Sign in with your browser"
 * (`components/auth/desktop-browser-sign-in.tsx`).
 */
export default function SignInPage() {
  useSignedOutToast();
  if (DesktopBrowserSignIn && isDesktop())
    return (
      <Suspense fallback={null}>
        <DesktopBrowserSignIn />
      </Suspense>
    );
  return <WebSignInPage />;
}

/** After "Sign out": one "Signed out" toast on arrival (ui.md 5g.8), never a page of its own. */
function useSignedOutToast() {
  const { t } = useI18n();
  const taken = useRef(false);
  useEffect(() => {
    // Once per arrival: the note is taken on the first run only.
    if (taken.current) return;
    taken.current = true;
    if (takeSignedOutNote()) notify.success(t("auth.signedOut.toast"));
  }, [t]);
}

type StepScreen = "email" | "workspace" | "method" | "magic_sent" | "two_factor" | "backup_code";
type StepMethod =
  | "password"
  | "passkey"
  | "magic_link"
  | "social"
  | "totp"
  | "backup_code"
  | "none";

function WebSignInPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { feed: feedTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const { status, signIn, completeTwoFactor } = useConsoleSession();
  const { t, locale } = useI18n();
  const track = useTrack();
  const academy = useAuthAcademy();
  // Sign-up closed: a social sign-in for an unknown account ends in "you need an invitation".
  const availability = useSignupAvailability().data;
  const signupClosed = availability?.open === false;
  // Cloudflare Turnstile on the sign-in link (ACA-2430): rendered only when the server asks.
  const captcha = turnstileMode(availability?.captcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  // The quick methods above the email field (Google, Apple, passkey first) change how people sign
  // in, so they ship behind `earlyAccess` (off in every environment); off = the layout as before.
  const quick = useFlag("earlyAccess");

  const hint = currentWorkspaceHint();
  /** The email handed over by /session-expired (router state — never the URL). */
  const carried = (location.state as { email?: unknown } | null)?.email;

  // A station sign-out leaves a device note (lib/kiosk-lock.ts): no automatic sign-in on this page
  // (Google One Tap, passkey autofill) until someone signs in by hand (review P1).
  const [afterStation] = useState(() => deviceStationSignOutNote());
  useEffect(() => {
    if (status === "ready") clearDeviceStationSignOutNote();
  }, [status]);
  const [step, setStep] = useState<Step<Workspace>>({ kind: "identify" });
  const [email, setEmail] = useState(typeof carried === "string" ? carried : "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeStatus, setCodeStatus] = useState<CodeStatus>("idle");
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // Better Auth returns to errorCallbackURL with ?error= when the provider denied or no account exists.
  const returned = params.get("error");
  /** UAE PASS answered an unverified (SOP1) account: not signed in; ask them to upgrade it. */
  const [uaePassUpgrade, setUaePassUpgrade] = useState(isUaePassSop1Error(returned));
  const [error, setError] = useState<string | null>(
    returned && returned !== "signup_disabled" && !isUaePassSop1Error(returned)
      ? t("auth.signIn.error.socialDenied")
      : null,
  );
  // The provider knew the person but no account matches: with sign-up closed that means an invitation.
  const [noAccount, setNoAccount] = useState(returned === "signup_disabled");
  /** One neutral line on the email step (a passkey that was not used), never red (ui.md 5g.8). */
  const [notice, setNotice] = useState<string | null>(null);
  /** First name of an account with no console role: known only after it signed in, never before. */
  const [appOnly, setAppOnly] = useState<string | null>(null);
  /** Social providers the server has configured (from the lookup). */
  const [offeredProviders, setProviders] = useState<readonly SocialProvider[]>(
    quick ? ["google", "apple"] : [],
  );
  // After a station sign-out no quick sign-in is offered at all (Google, Apple, UAE PASS): the
  // station's browser must not turn "Forgot the PIN" into one click back into the console (R1).
  const providers: readonly SocialProvider[] = afterStation ? [] : offeredProviders;
  /** Methods the server offers for the looked-up address (the same answer for any address). */
  const [methods, setMethods] = useState<readonly SignInMethod[]>([]);
  const emailRef = useRef<HTMLInputElement>(null);

  const step$ = (
    screen: StepScreen,
    method: StepMethod,
    outcome: "shown" | "success" | "failure",
  ) =>
    track("auth_step", {
      screen,
      method,
      outcome,
      surface: "console",
      has_academy_context: Boolean(academy),
    });

  /** Into the console: on the sign-in host (`auth.`), across to the academy host or `app.`. */
  const proceed = () => {
    const away = afterSignInUrl(next);
    if (away) window.location.replace(away);
    else void navigate(next, { replace: true });
  };

  // An academy's custom domain signs in on the sign-in host by PKCE redirect (ADR 0014 §4): a
  // full load, so the Worker (src/worker/custom-host.ts) starts it.
  useEffect(() => {
    if (currentCustomDomainHint())
      window.location.replace(`/auth/start?next=${encodeURIComponent(next)}`);
  }, [next]);

  // Already signed in (and not mid-flow): go straight in.
  useEffect(() => {
    if (status !== "ready" || step.kind !== "identify") return;
    const away = afterSignInUrl(next);
    if (away) window.location.replace(away);
    else void navigate(next, { replace: true });
  }, [status, step.kind, next, navigate]);

  // Spec 044, 10.2: an error moves focus to the field it is about; so does the passkey's neutral line.
  useEffect(() => {
    if ((error || notice) && step.kind === "identify") emailRef.current?.focus();
  }, [error, notice, step.kind]);

  const backTo = (to: Step<Workspace>) => {
    setError(null);
    setAppOnly(null);
    setCode("");
    setCodeStatus("idle");
    setStep(to);
  };

  async function identify(address: string) {
    setBusy("identify");
    setError(null);
    setNotice(null);
    setAppOnly(null);
    try {
      const result = await lookupWorkspaces(address);
      const workspaces = result.workspaces;
      const offered = result.socialProviders.filter(
        (p) => p === "google" || p === "apple" || p === "uaepass",
      );
      setProviders(offered);
      setMethods(result.methods);
      const route = routeLookup(result, { surface: "console", hint });
      step$("email", "none", "success");
      // Whether an account exists is never said here: a known address, a mobile-only one and an
      // unknown one all reach the method step. The proof is the sign-in itself.
      if (afterLookup(route) === "workspace")
        setStep({ kind: "workspace", email: address, workspaces });
      else
        setStep({
          kind: "method",
          email: address,
          workspace: route.next === "method" ? route.workspace : null,
          workspaces: route.next === "method" ? workspaces : [],
        });
    } catch (e) {
      step$("email", "none", "failure");
      // Shown on the email field (field-errors.ts): network, rate limit, an invalid address.
      const m = authErrors(e, "signIn");
      const key = m.fields.email ?? m.form ?? "auth.signIn.error.generic";
      setError(t.dynamic(key, key));
    } finally {
      setBusy(null);
    }
  }

  /** The session exists: check membership of the chosen academy, then go to `next`. */
  async function enter(target: Chosen<Workspace>, viaPassword = false) {
    // A sign-in that got this far was made by hand (the automatic ones are off while the note is set).
    clearDeviceStationSignOutNote();
    let me: Awaited<ReturnType<typeof api.me>>;
    try {
      me = await api.me();
    } catch (e) {
      // Signed in, but no academy yet: a trial sign-up that stopped after verifying the email
      // (step 3, "create your academy", never ran). Finish sign-up instead of a dead end.
      if (isApiError(e, "permission_denied")) {
        void navigate("/sign-up?step=academy", { replace: true });
        return;
      }
      throw e;
    }
    const chosen = target.workspace;
    if (chosen) {
      try {
        validateTenantSwitch(me.memberships, chosen.tenantId);
      } catch (e) {
        if (!isIdentityError(e, "not_a_member")) throw e;
        setError(t("auth.signIn.notMember", { name: chosen.name }));
        return;
      }
    }
    const active = me.memberships.find((m) => m.tenant.id === me.activeTenantId);
    const slug = chosen?.slug ?? active?.tenant.slug;
    if (slug) markWorkspaceActive(slug);
    // Paint the academy's brand here, while the sign-in button still shows its spinner, so the
    // console opens in the academy's colours (the theme runtime animates the change) instead
    // of opening in Academorix colours and switching a few seconds later. The result seeds the
    // query <ThemeSync> reads, so it doesn't fetch again. A failure only delays the brand.
    try {
      const view = await queryClient.fetchQuery({
        queryKey: themingKeys.tenant,
        queryFn: () => api.tenantTheme(),
        staleTime: 0,
      });
      // ACA-2145: an unsaved colour or logo is the academy's own branding, never Academorix's.
      const brand = active?.tenant;
      feedTheme({
        tenantId: view.tenantId,
        tenantInput: academyThemeInput(
          view.theme,
          brand && brand.id === view.tenantId
            ? {
                logo: { light: brand.logoUrl ?? null, dark: null },
                theme: { brandColor: brand.brandColor },
              }
            : null,
        ),
      });
    } catch {
      /* <ThemeSync> applies it once the console loads */
    }
    if (viaPassword && (await passkeyOfferDue())) {
      setStep({ kind: "passkey-offer" });
      return;
    }
    proceed();
  }

  /** Every method ends here: create the session (or ask for the second factor). */
  async function complete(method: "password" | "passkey", target: Chosen<Workspace>) {
    setBusy(method);
    setError(null);
    setNotice(null);
    setAppOnly(null);
    const input: ConsoleSignIn =
      method === "password"
        ? { email: target.email, method, password }
        : { email: target.email, method };
    const r = await signIn(input);
    setBusy(null);
    if (!r.ok) {
      step$("method", method, "failure");
      if (r.reason === "two_factor") {
        setPassword("");
        setCode("");
        setCodeStatus("idle");
        setStep({ kind: "two-factor", factor: "totp", ...target });
        step$("two_factor", "totp", "shown");
      } else if (r.reason === "passkey") {
        // Spec 044, 4.3: a real failure says why in plain words (no error name, ui.md 5g.8).
        setError(t(`auth.passkey.error.${r.errorName}`));
      } else if (r.reason === "cancelled") {
        // A closed passkey prompt is not an error (ui.md 5g.8): back to the email field with one
        // neutral line; the address typed so far stays.
        const back = passkeyCancelled();
        setStep({ kind: back.step });
        setNotice(t(back.notice));
      } else if (r.reason === "network") setError(t("auth.error.network"));
      else if (r.reason === "no_console") {
        // After a successful sign-in only. A passkey from the email step has no method step.
        if (step.kind === "identify") setError(t("auth.signIn.useMobile", { name: r.name }));
        else setAppOnly(r.name);
      } else if (r.reason === "unknown_account") setError(t("auth.signIn.error.credentials"));
      else setError("message" in r ? r.message : t("auth.signIn.error.generic"));
      return;
    }
    step$("method", method, "success");
    await enter(target, method === "password");
  }

  async function verifyFactor(
    target: Chosen<Workspace>,
    factor: "totp" | "backup_code",
    value = code,
  ) {
    if (!value.trim()) return setError(t("auth.twoFactor.empty"));
    setBusy("two-factor");
    setError(null);
    setCodeStatus("verifying");
    const r = await completeTwoFactor({ factor, code: value, trustDevice: trust });
    setBusy(null);
    const screen = factor === "totp" ? "two_factor" : "backup_code";
    if (!r.ok) {
      step$(screen, factor, "failure");
      if (r.reason === "no_console") {
        setCodeStatus("idle");
        // One Tap and passkey autofill carry no address: the method step has nothing to show.
        if (!target.email) setError(t("auth.signIn.useMobile", { name: r.name }));
        else setAppOnly(r.name);
        setStep(target.email ? { kind: "method", ...target } : { kind: "identify" });
        return;
      }
      setCodeStatus(r.reason === "network" || r.reason === "error" ? "idle" : "invalid");
      setError(
        r.reason === "rate_limited"
          ? t("auth.twoFactor.rateLimited")
          : r.reason === "invalid_code"
            ? t("auth.twoFactor.invalid")
            : r.reason === "network"
              ? t("auth.error.network")
              : t("auth.signIn.error.generic"),
      );
      return;
    }
    setCodeStatus("valid");
    step$(screen, factor, "success");
    await enter(target, true);
  }

  /**
   * One email: the sign-in link (its page confirms by a POST, ACA-2199) and, for an existing
   * account, the six-digit code that works only in this browser (identity sign-in-code.ts).
   */
  async function sendCode(target: Chosen<Workspace>) {
    setError(null);
    setAppOnly(null);
    // Cloudflare Turnstile on the sign-in link (ACA-2170): the same gate as before ACA-2199.
    if (captcha === "unconfigured") return setError(t("console.turnstile.unconfigured"));
    if (captcha === "on" && !turnstileToken) return setError(t("console.turnstile.required"));
    setBusy("code");
    try {
      await identity.requestMagicLink({
        ...(captcha === "on" && turnstileToken ? { turnstileToken } : {}),
        email: target.email,
        // Back to this page with the same destination (spec 044, 1.5).
        callbackURL: `${window.location.origin}/sign-in${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`,
      });
      step$("magic_sent", "magic_link", "shown");
      setCode("");
      setCodeStatus("idle");
      setStep({ kind: "code", sentAt: Date.now(), ...target });
    } catch (e) {
      step$("method", "magic_link", "failure");
      // The check was refused: the server's own sentence (the provider code names it), not "try again".
      const refused = isIdentityError(e) ? turnstileRefusalCode(e.detail) : null;
      setError(
        refused
          ? t.dynamic(`error.code.${refused}`, t("auth.signIn.error.magicLink"))
          : t(isNetworkFailure(e) ? "auth.error.network" : "auth.signIn.error.magicLink"),
      );
    } finally {
      setBusy(null);
      // A token is single use: ask the widget for a new one (a no-op while it is off).
      if (captcha === "on") setTurnstileReset((n) => n + 1);
    }
  }

  /**
   * The typed code signs this browser in (the same session as opening the link). Every refusal
   * reads the same. A signed-in account that holds no console role is signed out again, and only
   * then does the page say it uses the mobile app. The console then opens with a full load, like
   * after the link, so its session starts from the new cookie.
   */
  async function verifyEmailCode(target: Chosen<Workspace>, value: string) {
    if (!codeComplete(value) || busy === "verify") return;
    setBusy("verify");
    setError(null);
    setCodeStatus("verifying");
    try {
      await identity.signInWithEmailCode({ email: target.email, code: value });
    } catch (e) {
      step$("magic_sent", "magic_link", "failure");
      const kind = codeFailure({
        rateLimited: isIdentityError(e, "rate_limited"),
        network: isNetworkFailure(e),
      });
      setCodeStatus(kind === "network" ? "idle" : "invalid");
      setError(
        t(
          kind === "network"
            ? "auth.error.network"
            : kind === "rate_limited"
              ? "console.signIn.codeRateLimited"
              : "console.signIn.codeWrong",
        ),
      );
      setBusy(null);
      return;
    }
    // What the accepted code led to (model.ts `afterCodeSignIn`, tested there).
    let me: Awaited<ReturnType<typeof api.me>> | null = null;
    let meError: "unauthenticated" | "permission_denied" | "other" | null = null;
    try {
      me = await api.me();
    } catch (e) {
      meError = isApiError(e, "unauthenticated")
        ? "unauthenticated"
        : isApiError(e, "permission_denied")
          ? "permission_denied"
          : "other";
    }
    const outcome = afterCodeSignIn({
      meError,
      holdsConsole: me !== null && holdsConsoleSession(me),
      pendingInvite: pendingInvite() !== null,
    });
    if (outcome === "session_missing") {
      // The code is spent but this browser holds no session: say so, never a silent loop back here.
      step$("magic_sent", "magic_link", "failure");
      setCodeStatus("idle");
      setCode("");
      setError(t("console.signIn.codeSessionLost"));
      setBusy(null);
      return;
    }
    if (outcome === "finish_sign_up") {
      // Signed in, but no academy yet: finish sign-up instead of a dead end.
      window.location.assign("/sign-up?step=academy");
      return;
    }
    if (outcome === "app_only" && me) {
      await identity.signOut().catch(() => undefined);
      setCodeStatus("idle");
      setCode("");
      setAppOnly(me.user.firstName);
      setBusy(null);
      return;
    }
    setCodeStatus("valid");
    clearDeviceStationSignOutNote();
    step$("magic_sent", "magic_link", "success");
    window.location.assign(afterSignInUrl(next) ?? next);
  }

  async function signInSocial(provider: SocialProvider) {
    setBusy(provider);
    setError(null);
    setNoAccount(false);
    setUaePassUpgrade(false);
    try {
      const r = await identity.signInSocial({
        provider,
        errorCallbackURL: `${window.location.origin}/sign-in`,
        // Back to this page with the same destination, like the magic link.
        callbackURL: `${window.location.origin}/sign-in${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`,
        // UAE PASS pages in this page's language (EN / AR), the web login level.
        ...(provider === "uaepass"
          ? { authorizationParams: uaePassAuthorizationParams(locale) }
          : {}),
      });
      if (r.status !== "redirect") throw new Error("no redirect");
      step$("method", "social", "shown");
      // Sign-out then also ends the UAE PASS session (ADR 0011 §9).
      if (provider === "uaepass") markUaePassSession();
      window.location.assign(r.url);
    } catch (e) {
      step$("method", "social", "failure");
      setBusy(null);
      setError(t(isNetworkFailure(e) ? "auth.error.network" : "auth.signIn.error.social"));
    }
  }

  /** Google One Tap and the passkey autofill complete a sign-in without the email step. */
  const anonymous: Chosen<Workspace> = { email: "", workspace: null, workspaces: [] };
  const identifying = step.kind === "identify" && status !== "ready";
  useGoogleOneTap(
    identifying && !afterStation && Boolean(GOOGLE_CLIENT_ID),
    (idToken) => {
      void (async () => {
        setBusy("google");
        const r = await signIn({ email: "", method: "google_token", idToken });
        setBusy(null);
        if (r.ok) await enter(anonymous);
        else if (r.reason === "two_factor")
          setStep({ kind: "two-factor", factor: "totp", ...anonymous });
        else if (r.reason === "no_console") setError(t("auth.signIn.useMobile", { name: r.name }));
        else setError(t("auth.signIn.error.social"));
      })();
    },
    locale,
  );

  // WebAuthn conditional UI: the email field offers the browser's passkeys; picking one signs in.
  useEffect(() => {
    if (!identifying || afterStation) return;
    let live = true;
    void (async () => {
      try {
        if (!(await window.PublicKeyCredential?.isConditionalMediationAvailable?.())) return;
      } catch {
        return;
      }
      if (!live) return;
      const r = await signIn({ email: "", method: "passkey", autoFill: true });
      if (!live) return;
      if (r.ok) await enter(anonymous);
      else if (r.reason === "two_factor")
        setStep({ kind: "two-factor", factor: "totp", ...anonymous });
      // Any other end (dismissed, superseded by the button, no passkey) is quiet by design.
    })();
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one ceremony per visit to the email step
  }, [identifying]);

  const frame = (children: React.ReactNode) => (
    <AuthFrame context="signin" docTitle={t("auth.signIn.docTitle")}>
      <div className="space-y-2">
        <h1 className="type-title text-[28px] leading-none italic">{t("auth.signIn.title")}</h1>
        <p className="type-small text-muted">{t("auth.signIn.subtitle")}</p>
      </div>
      {children}
      <GoogleOneTapHost />
    </AuthFrame>
  );

  if (step.kind === "passkey-offer") return frame(<PasskeyOffer onDone={proceed} />);

  if (step.kind === "find")
    return frame(
      <FindAcademyStep
        onBack={() => setStep({ kind: "identify" })}
        onFind={(address) => {
          setEmail(address);
          setStep({ kind: "identify" });
          void identify(address);
        }}
      />,
    );

  if (step.kind === "workspace")
    return frame(
      <ChooseAcademyStep
        email={step.email}
        workspaces={step.workspaces}
        onBack={() => backTo({ kind: "identify" })}
        onPick={(w) =>
          setStep({ kind: "method", email: step.email, workspace: w, workspaces: step.workspaces })
        }
      />,
    );

  if (step.kind === "two-factor") {
    const chosen: Chosen<Workspace> = {
      email: step.email,
      workspace: step.workspace,
      workspaces: step.workspaces,
    };
    return frame(
      <FactorStep
        busy={busy === "two-factor"}
        code={code}
        error={error}
        factor={step.factor}
        status={codeStatus}
        trust={trust}
        onBack={() => backTo({ kind: "method", ...chosen })}
        onCode={(v) => {
          setCode(v);
          setError(null);
          setCodeStatus("idle");
        }}
        onSwitch={() => {
          setCode("");
          setError(null);
          setCodeStatus("idle");
          const factor = step.factor === "totp" ? "backup_code" : "totp";
          step$(factor === "totp" ? "two_factor" : "backup_code", factor, "shown");
          setStep({ ...step, factor });
        }}
        onTrust={setTrust}
        onVerify={(v) => void verifyFactor(chosen, step.factor, v)}
      />,
    );
  }

  // The Turnstile check for the sign-in link (ACA-2170): beside "Email me a link" and the resend.
  const linkTurnstile = methods.includes("magic_link") ? (
    <TurnstileField
      action="magic-link"
      mode={captcha}
      resetKey={turnstileReset}
      onToken={setTurnstileToken}
    />
  ) : null;

  if (step.kind === "code") {
    const chosen: Chosen<Workspace> = {
      email: step.email,
      workspace: step.workspace,
      workspaces: step.workspaces,
    };
    return frame(
      <CodeStep
        appOnly={appOnly}
        code={code}
        email={step.email}
        error={error}
        sentAt={step.sentAt}
        status={codeStatus}
        turnstile={linkTurnstile}
        onCode={(v) => {
          setCode(v);
          setError(null);
          setCodeStatus("idle");
        }}
        onResend={() => {
          if (busy !== "code") void sendCode(chosen);
        }}
        onUsePassword={() => backTo({ kind: "method", ...chosen })}
        onVerify={(v) => void verifyEmailCode(chosen, v)}
      />,
    );
  }

  if (step.kind === "method") {
    const chosen: Chosen<Workspace> = {
      email: step.email,
      workspace: step.workspace,
      workspaces: step.workspaces,
    };
    return frame(
      <MethodStep
        appOnly={appOnly}
        busy={busy}
        chosen={chosen}
        error={error}
        password={password}
        plan={methodPlan({ methods, providers, quick })}
        turnstile={linkTurnstile}
        onBack={() =>
          backTo(
            step.workspaces.length > 1
              ? { kind: "workspace", email: step.email, workspaces: step.workspaces }
              : { kind: "identify" },
          )
        }
        onCode={() => void sendCode(chosen)}
        onError={setError}
        onPassword={(v) => {
          setPassword(v);
          setError(null);
        }}
        onPasskey={() => void complete("passkey", chosen)}
        onSocial={(p) => void signInSocial(p)}
        onSubmitPassword={() => void complete("password", chosen)}
      />,
    );
  }

  // --- identify ---
  return frame(
    <EmailStep
      busy={busy}
      email={email}
      error={error}
      footer={
        DevTools ? (
          <Suspense fallback={null}>
            <DevTools
              onPick={(address) => {
                setEmail(address);
                void identify(address);
              }}
              onSignedIn={() => {
                // "Sign in now" set the session cookie: open the console with a full load, as
                // after a typed code, so its session starts from the new cookie.
                clearDeviceStationSignOutNote();
                window.location.assign(afterSignInUrl(next) ?? next);
              }}
            />
          </Suspense>
        ) : null
      }
      inputRef={emailRef}
      noAccount={noAccount}
      quick={quick}
      showApple={providers.includes("apple")}
      showGoogle={providers.includes("google")}
      signupClosed={signupClosed}
      uaePassUpgrade={uaePassUpgrade}
      notice={notice}
      onEmail={(v) => {
        setEmail(v);
        setError(null);
        setNotice(null);
      }}
      onFind={() => setStep({ kind: "find" })}
      onPasskey={() => void complete("passkey", anonymous)}
      onSocial={(p) => void signInSocial(p)}
      onSubmit={() => {
        if (email.trim()) void identify(email.trim());
        else setError(t("auth.signIn.error.email"));
      }}
    />,
  );
}
