import { isApiError, stableErrorCode } from "@academorix/api";
import { useTrack } from "@academorix/analytics/react";
import {
  themingKeys,
  useApi,
  useDiscoverSignIn,
  useFlag,
  useSignupAvailability,
  useStartMemberRecovery,
  useVerifyMemberRecovery,
} from "@academorix/api/react";
import {
  isIdentityError,
  isPasskeyCancel,
  isUaePassSop1Error,
  passkeyErrorName,
  passkeyFailureCopyKey,
  passkeyFailureLine,
  routeLookup,
  uaePassAuthorizationParams,
  validateTenantSwitch,
  type SignInMethod,
  type SocialProvider,
} from "@academorix/identity";
import { Button, Card, Spinner } from "@heroui/react";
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
import { RecoveryCodeStep, RecoveryStartStep } from "@/components/auth/sign-in/recovery-steps";
import {
  AuthorityStep,
  HelpStep,
  SsoStep,
  UnknownRealmCard,
} from "@/components/auth/sign-in/realm-steps";
import { notify } from "@/components/platform/notify";
import type { CodeStatus } from "@/components/platform";
import {
  clearDeviceStationSignOutNote,
  deviceStationSignOutNote,
} from "@/functions/kiosk-guard.function";
import { isTauriShell } from "@/functions/desktop-env.function";
import { academyThemeInput } from "@/functions/academy-theme.function";
import { useAuthAcademy } from "@/functions/auth-branding.function";
import { useAuthRealm } from "@/functions/auth-realm";
import { landingAfterSignIn } from "@/functions/realm-choice";
import {
  safeNext,
  signInContinues,
  useConsoleSession,
  type ConsoleSignIn,
} from "@/components/console-session/console-session";
import { isNoAcademyAnswer } from "@/functions/sign-in-landing.function";
import { holdsConsoleSession, takeSignedOutNote } from "@/functions/session-status.function";
import { useTheme } from "@/components/theme/theme";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { turnstileMode, turnstileRefusalCode } from "@/functions/turnstile.function";
import { isNetworkFailure } from "@/functions/network-error.function";
import {
  newRecoveryVerifier,
  recoveryChallengeOf,
  recoveryFailure,
} from "@/functions/member-recovery";
import { markUaePassSession } from "@/functions/uae-pass-session.function";
import {
  encodeSsoNote,
  helpCentreUrl,
  narrowLookup,
  orgGuestRoleRefusal,
  orgSsoRefusal,
  SSO_NOTE_KEY,
} from "@/functions/sign-in-realm";
import {
  lookupWorkspaces,
  markWorkspaceActive,
  type Workspace,
} from "@/functions/workspace-directory.function";
import {
  afterSignInUrl,
  CONSOLE_APEX,
  currentCustomDomainHint,
  currentWorkspaceHint,
} from "@/functions/workspace-host.function";
import { authHost } from "../worker/hosts";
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
 *
 * Sign-in by realm (ADR 0056, ui.md 5e "Sign-in by realm"): the host the page is for decides its
 * realm (lib/auth-realm.ts). An academy keeps every way in; an organization offers what its
 * policy allows and, after the email, its single sign-on when the address's domain has one
 * (home-realm discovery); an authority's officials get its single sign-on or a passkey and never a
 * password. An unknown host is one plain page. Every way back goes to the person's own address
 * (`?workspace=` kept through the emailed link and the providers; a realm host's hand-off).
 */

/**
 * The Tauri app's window is not a web origin: a passkey fails in it (NotAllowedError), a
 * provider's page and an emailed link finish in the browser, and the API's session cookie
 * cannot belong to it, so no method can finish in the window. The app therefore never shows
 * this page's methods at any step: its one action is "Sign in with your browser"
 * (`components/auth/desktop-browser-sign-in.tsx`).
 */
export default function SignInPage() {
  useSignedOutToast();
  // The Electron app's sign-in is built on its auth seam (apps/desktop README "The auth seam").
  if (DesktopBrowserSignIn && isTauriShell())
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
  const askedNext = safeNext(params.get("next"));
  const { status, signIn, completeTwoFactor } = useConsoleSession();
  const { t, locale } = useI18n();
  const track = useTrack();
  const academy = useAuthAcademy();
  const { realm, ways, retry: retryRealm, retrying: realmRetrying } = useAuthRealm();
  const discover = useDiscoverSignIn();
  // Sign-up closed: a social sign-in for an unknown account ends in "you need an invitation".
  const availability = useSignupAvailability().data;
  const signupClosed = availability?.open === false;
  // Cloudflare Turnstile on the sign-in link (ACA-2430): rendered only when the server asks.
  const captcha = turnstileMode(availability?.captcha);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  // Cloudflare Turnstile on password sign-in (ACA-2952 wave 2): its own switch and its own widget.
  const passwordCaptcha = turnstileMode(availability?.passwordCaptcha);
  const [passwordToken, setPasswordToken] = useState<string | null>(null);
  const [passwordReset, setPasswordReset] = useState(0);
  // The quick methods above the email field (Google, Apple, passkey first) change how people sign
  // in, so they ship behind `earlyAccess` (off in every environment); off = the layout as before.
  const quick = useFlag("earlyAccess");
  // ACA-2768: a member who lost every second factor asks for recovery from "Can't use any of
  // these?" or "Can't sign in?", while the platform switch is on (the server checks it again).
  const recoveryOn = useFlag("identity.memberRecovery") === true;
  const startRecovery = useStartMemberRecovery();
  const verifyRecovery = useVerifyMemberRecovery();
  /** The recovery code works only with this tab's verifier: kept in memory, never stored. */
  const recoveryVerifier = useRef<string | null>(null);

  const hint = currentWorkspaceHint();
  // Board AuthRealmStates E: the platform's own sign-in lands on "Choose where to go", which goes
  // straight on to the console for anyone with one place or academies only.
  const next = landingAfterSignIn(askedNext, {
    platform: realm.status === "platform",
    workspaceHint: hint,
  });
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
  // ACA-2770: how long "Don't ask again on this device" may offer, from the server's answer to the
  // password (0: no box; a device it already trusts never reaches the second step).
  const [rememberDays, setRememberDays] = useState(0);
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
  // What the realm allows of them: an authority none, an organization what its policy names.
  const allowed = narrowLookup(ways, { methods, providers });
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

  /**
   * Where an emailed link or a provider brings the person back: this page with the same
   * destination and, on the sign-in host, the academy or organization it was opened for, so the
   * sign-in still ends on the person's own address (ADR 0014 §1).
   */
  const returnHere = () => {
    const q = new URLSearchParams();
    if (next !== "/") q.set("next", next);
    if (hint) q.set("workspace", hint);
    const search = q.toString();
    return `${window.location.origin}/sign-in${search ? `?${search}` : ""}`;
  };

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

  /** One line for a refused recovery step: a lost connection, a rate limit, a refused account. */
  const recoveryError = (e: unknown): string => {
    const errorCode = stableErrorCode(e) ?? null;
    const kind = recoveryFailure({
      network: isNetworkFailure(e),
      rateLimited: errorCode === "rate_limited" || isApiError(e, "resource_exhausted"),
      code: errorCode,
    });
    if (errorCode === "identity_enter_valid_email_address") return t("auth.recovery.emailInvalid");
    return t(
      kind === "network"
        ? "auth.error.network"
        : kind === "rate_limited"
          ? "console.signIn.codeRateLimited"
          : kind === "not_available"
            ? "auth.recovery.notAvailable"
            : "console.signIn.codeWrong",
    );
  };

  /**
   * ACA-2768: email a recovery code. The server answers the same for every address, so the next
   * step follows whatever the address is; the code works only with this tab's verifier.
   */
  async function sendRecoveryCode(address: string, from: "help" | "two-factor") {
    const target = address.trim();
    if (!target) return setError(t("auth.recovery.emailInvalid"));
    if (busy === "recover") return;
    setBusy("recover");
    setError(null);
    const verifier = newRecoveryVerifier();
    try {
      await startRecovery.mutateAsync({
        email: target,
        challenge: await recoveryChallengeOf(verifier),
        locale,
      });
      recoveryVerifier.current = verifier;
      setCode("");
      setCodeStatus("idle");
      setStep({ kind: "recover-code", email: target, sentAt: Date.now(), from });
    } catch (e) {
      setError(recoveryError(e));
    } finally {
      setBusy(null);
    }
  }

  /**
   * ACA-2768: the emailed code opens the waiting request. Nothing is removed yet: the sign-in's
   * first step says when it can be, and that every address and device on the account was told.
   */
  async function confirmRecoveryCode(
    target: { email: string; from: "help" | "two-factor" },
    value: string,
  ) {
    const verifier = recoveryVerifier.current;
    if (!codeComplete(value) || busy === "recover-code") return;
    if (!verifier) return backTo({ kind: "recover", from: target.from });
    setBusy("recover-code");
    setError(null);
    setCodeStatus("verifying");
    try {
      const r = await verifyRecovery.mutateAsync({ email: target.email, code: value, verifier });
      recoveryVerifier.current = null;
      setCodeStatus("valid");
      backTo({ kind: "identify" });
      setNotice(
        t("auth.recovery.requested", {
          time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
            new Date(r.waitUntil),
          ),
        }),
      );
    } catch (e) {
      setCodeStatus(isNetworkFailure(e) ? "idle" : "invalid");
      setError(recoveryError(e));
    } finally {
      setBusy(null);
    }
  }

  /**
   * The server refused the sign-in: the account's organization signs in only through its single
   * sign-on (identity `ORGANIZATION_SSO_REQUIRED`). Its words, or null for any other failure.
   */
  const ssoRefused = (e: unknown): string | null => {
    // A guest holding an owner or admin role in such an organization (option A, FIG-88).
    if (isIdentityError(e, "guest_role_refused")) {
      const g = orgGuestRoleRefusal(e.realm ?? { name: "" });
      return t(g.key, g.values);
    }
    if (!isIdentityError(e, "sso_required")) return null;
    const m = orgSsoRefusal(e.realm ?? { name: "", sso: null });
    return t(m.key, m.values);
  };

  async function identify(address: string, { discovery = true }: { discovery?: boolean } = {}) {
    setBusy("identify");
    setError(null);
    setNotice(null);
    setAppOnly(null);
    try {
      // An organization's (or an academy's) single sign-on for this address's domain, first.
      if (
        discovery &&
        realm.status === "found" &&
        realm.host &&
        (realm.discovery || ways.sso.length > 0)
      ) {
        const found = await discover
          .mutateAsync({ host: realm.host, email: address })
          // Unreadable: the realm's other ways in; the server still refuses them where the
          // realm requires its single sign-on.
          .catch(() => null);
        if (found?.next === "sso") {
          step$("email", "none", "success");
          setStep({
            kind: "sso",
            email: address,
            label: found.label,
            required: found.required,
            startUrl: found.startUrl,
          });
          return;
        }
        // Single sign-on is the realm's only way in, and this address has none here.
        if (ways.ssoOnly) {
          step$("email", "none", "failure");
          setError(
            found ? t("auth.realm.sso.workEmail", { name: realm.name }) : t("auth.error.network"),
          );
          return;
        }
      }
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

  /**
   * To the realm's identity provider. The tab keeps where to continue (the realm host, `next`,
   * this sign-in's address) for `/sso/complete`; without storage the return opens this console.
   */
  function goSso(url: string, busyKey: string) {
    if (realm.status !== "found" || !realm.host) return;
    setBusy(busyKey);
    try {
      sessionStorage.setItem(
        SSO_NOTE_KEY,
        encodeSsoNote({
          host: realm.host,
          next,
          back: `${location.pathname}${location.search}`,
        }),
      );
    } catch {
      /* storage blocked: the return still signs in, then opens this console */
    }
    window.location.assign(url);
  }

  /**
   * An official's passkey (ADR 0057): identity directly, never the console session (an official
   * holds no academy), then on to the authority host's hand-off (`next`, `/custom-host?…`). A
   * closed prompt is one neutral line (ui.md 5g.8).
   */
  async function officialPasskey() {
    const address = email.trim();
    if (!address) return setError(t("auth.signIn.error.email"));
    setBusy("passkey");
    setError(null);
    setNotice(null);
    try {
      const out = await identity.signInPasskey({ email: address });
      if (out.status === "two_factor_required") {
        setCode("");
        setCodeStatus("idle");
        setRememberDays(out.rememberDays ?? 0);
        setStep({
          kind: "two-factor",
          factor: "totp",
          email: address,
          workspace: null,
          workspaces: [],
        });
        return;
      }
      if (out.status !== "signed_in") throw new Error("no session");
      step$("method", "passkey", "success");
      window.location.assign(next);
    } catch (e) {
      step$("method", "passkey", "failure");
      const refused = ssoRefused(e);
      const name = passkeyErrorName(e);
      if (refused) setError(refused);
      else if (isPasskeyCancel(name)) setNotice(t("auth.realm.authority.passkeyNotUsed"));
      else if (isNetworkFailure(e)) setError(t("auth.error.network"));
      // A real failure: one plain sentence from the one shared map (ACA-2765).
      else
        setError(t(passkeyFailureCopyKey(passkeyFailureLine(name, "sign_in"), { otherWay: true })));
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
      // ACA-3091: an invited official (or another page that runs without an academy) goes on to
      // `next`, the invitation, instead of sign-up.
      if (isNoAcademyAnswer(e) && signInContinues()) {
        proceed();
        return;
      }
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
    if (method === "password") {
      if (passwordCaptcha === "unconfigured") return setError(t("console.turnstile.unconfigured"));
      if (passwordCaptcha === "on" && !passwordToken)
        return setError(t("console.turnstile.required"));
    }
    setBusy(method);
    setError(null);
    setNotice(null);
    setAppOnly(null);
    const input: ConsoleSignIn =
      method === "password"
        ? {
            email: target.email,
            method,
            password,
            ...(passwordCaptcha === "on" && passwordToken ? { turnstileToken: passwordToken } : {}),
          }
        : { email: target.email, method };
    const r = await signIn(input);
    setBusy(null);
    // A token is single use: ask the widget for a new one after every password attempt.
    if (method === "password" && passwordCaptcha === "on") setPasswordReset((n) => n + 1);
    if (!r.ok) {
      step$("method", method, "failure");
      if (r.reason === "two_factor") {
        setPassword("");
        setCode("");
        setCodeStatus("idle");
        setRememberDays(r.rememberDays);
        setStep({ kind: "two-factor", factor: "totp", ...target });
        step$("two_factor", "totp", "shown");
      } else if (r.reason === "passkey") {
        // Spec 044, 4.3: a real failure says why in plain words from the one shared map (no error
        // name, ui.md 5g.8, ACA-2765); the email is the other way in.
        setError(
          t(passkeyFailureCopyKey(passkeyFailureLine(r.errorName, "sign_in"), { otherWay: true })),
        );
      } else if (r.reason === "cancelled") {
        // A closed passkey prompt is not an error (ui.md 5g.8): back to the email field with one
        // neutral line; the address typed so far stays.
        const back = passkeyCancelled();
        setStep({ kind: back.step });
        setNotice(t(back.notice));
      } else if (r.reason === "network") setError(t("auth.error.network"));
      else if (r.reason === "sso_required") setError(t(r.words.key, r.words.values));
      else if (r.reason === "no_console") {
        // After a successful sign-in only. A passkey from the email step has no method step.
        if (step.kind === "identify") setError(t("auth.signIn.useMobile", { name: r.name }));
        else setAppOnly(r.name);
      } else if (r.reason === "unknown_account") setError(t("auth.signIn.error.credentials"));
      // The check was refused: the server's own sentence for its code, not "try again".
      else if (r.reason === "turnstile")
        setError(t.dynamic(`error.code.${r.code}`, t("auth.signIn.error.generic")));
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
    if (!ways.console) return verifyOfficialFactor(factor, value);
    setBusy("two-factor");
    setError(null);
    setCodeStatus("verifying");
    const r = await completeTwoFactor({
      factor,
      code: value,
      trustDevice: trust && rememberDays > 0,
    });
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
      if (r.reason === "sso_required") {
        setCodeStatus("idle");
        setError(t(r.words.key, r.words.values));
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

  /** An official's second step: identity directly, then the authority host's hand-off. */
  async function verifyOfficialFactor(factor: "totp" | "backup_code", value: string) {
    setBusy("two-factor");
    setError(null);
    setCodeStatus("verifying");
    const screen = factor === "totp" ? "two_factor" : "backup_code";
    try {
      const out = await identity.verify2FA({
        factor,
        code: value,
        trustDevice: trust && rememberDays > 0,
      });
      if (out.status !== "signed_in") throw new Error("no session");
      setCodeStatus("valid");
      step$(screen, factor, "success");
      window.location.assign(next);
    } catch (e) {
      step$(screen, factor, "failure");
      const network = isNetworkFailure(e);
      const refused = ssoRefused(e);
      setCodeStatus(network || refused ? "idle" : "invalid");
      setError(
        refused ??
          (isIdentityError(e, "rate_limited")
            ? t("auth.twoFactor.rateLimited")
            : isIdentityError(e, "invalid_code") || isIdentityError(e, "invalid_credentials")
              ? t("auth.twoFactor.invalid")
              : network
                ? t("auth.error.network")
                : t("auth.signIn.error.generic")),
      );
    } finally {
      setBusy(null);
    }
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
        // Back to this page with the same destination (spec 044, 1.5) and realm.
        callbackURL: returnHere(),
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
      const refused = ssoRefused(e);
      if (refused) {
        setCodeStatus("idle");
        setError(refused);
        setBusy(null);
        return;
      }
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
      // ACA-3091: every page that runs without an academy (an Oversight invitation too).
      pendingInvite: signInContinues(),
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
        errorCallbackURL: returnHere(),
        // Back to this page with the same destination and realm, like the magic link.
        callbackURL: returnHere(),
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
    identifying && !afterStation && Boolean(GOOGLE_CLIENT_ID) && ways.providers.includes("google"),
    (idToken) => {
      void (async () => {
        setBusy("google");
        const r = await signIn({ email: "", method: "google_token", idToken });
        setBusy(null);
        if (r.ok) await enter(anonymous);
        else if (r.reason === "two_factor") {
          setRememberDays(r.rememberDays);
          setStep({ kind: "two-factor", factor: "totp", ...anonymous });
        } else if (r.reason === "no_console")
          setError(t("auth.signIn.useMobile", { name: r.name }));
        else if (r.reason === "sso_required") setError(t(r.words.key, r.words.values));
        else setError(t("auth.signIn.error.social"));
      })();
    },
    locale,
  );

  // WebAuthn conditional UI: the email field offers the browser's passkeys; picking one signs in.
  useEffect(() => {
    if (!identifying || afterStation) return;
    // Officials sign in through identity alone, and a realm still loading may be an authority.
    if (!ways.console || realm.status === "pending") return;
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
      else if (r.reason === "two_factor") {
        setRememberDays(r.rememberDays);
        setStep({ kind: "two-factor", factor: "totp", ...anonymous });
      }
      // The server's refusal is said; any other end (dismissed, superseded by the button, no
      // passkey) is quiet by design.
      else if (r.reason === "sso_required") setError(t(r.words.key, r.words.values));
    })();
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one ceremony per visit to the email step
  }, [identifying]);

  // An organization's and an authority's page names the realm (board AuthRealmSignIn). While the
  // realm is unknown (loading, or its context unreadable) the page names no kind at all: it may be
  // an organization's or an authority's, never "Academy console".
  const named = realm.status === "found" ? (realm.shortName ?? realm.name) : "";
  const unsettled = realm.status === "pending" || realm.status === "unavailable";
  const realmTitle = unsettled
    ? t("auth.signIn.heading")
    : realm.status === "found" && realm.kind !== "academy"
      ? t("auth.realm.signInTo", { name: realm.name })
      : t("auth.signIn.title");
  const realmSubtitle = unsettled
    ? null
    : realm.status === "found" && realm.kind === "organization"
      ? t("auth.realm.organization.subtitle", { name: realm.name })
      : realm.status === "found" && realm.kind === "authority"
        ? t("auth.realm.authority.subtitle", { name: named })
        : t("auth.signIn.subtitle");
  const frame = (children: React.ReactNode) => (
    <AuthFrame context="signin" docTitle={t("auth.signIn.docTitle")}>
      <div className="space-y-2">
        <h1
          className={
            realm.status === "found" && realm.kind === "authority"
              ? "font-endorse text-[28px] leading-tight font-semibold"
              : "type-title text-[28px] leading-none italic"
          }
        >
          {realmTitle}
        </h1>
        {realmSubtitle ? <p className="type-small text-muted">{realmSubtitle}</p> : null}
      </div>
      {children}
      <GoogleOneTapHost />
    </AuthFrame>
  );

  // An address nobody signs in at: one plain page (board AuthRealmStates A), nothing disclosed.
  if (realm.status === "unknown")
    return (
      <AuthFrame context="signin" docTitle={t("auth.realm.unknown.docTitle")}>
        <UnknownRealmCard
          help={helpCentreUrl(CONSOLE_APEX)}
          onPlatform={() =>
            window.location.assign(
              CONSOLE_APEX ? `https://${authHost(CONSOLE_APEX)}/sign-in` : "/sign-in",
            )
          }
        />
      </AuthFrame>
    );

  // The realm's context could not be read (offline, rate-limited, a server error): no way in is
  // drawn, only "try again". The host may be an authority's, whose officials never see a password.
  if (realm.status === "unavailable")
    return frame(
      <Card className="space-y-4 p-5" data-testid="realm-unavailable">
        <div className="space-y-1" role="alert">
          <h2 className="type-h3">{t("auth.realm.unavailable.title")}</h2>
          <p className="type-small text-muted">{t("auth.realm.unavailable.body")}</p>
        </div>
        <Button fullWidth isPending={realmRetrying} onPress={retryRealm}>
          {t("auth.realm.sso.tryAgain")}
        </Button>
      </Card>,
    );

  // The realm is on its way: no way in is drawn until the page knows which ones it may offer.
  if (realm.status === "pending")
    return frame(
      <Card className="flex-row items-center gap-3 p-5" data-testid="realm-pending">
        <Spinner size="sm" />
        <p className="type-small" role="status">
          {t("auth.realm.loading")}
        </p>
      </Card>,
    );

  if (step.kind === "help")
    return frame(
      <HelpStep
        realm={realm}
        ways={ways}
        onBack={() => backTo({ kind: "identify" })}
        onFind={() => setStep({ kind: "find" })}
        onRecover={
          recoveryOn && ways.console ? () => backTo({ kind: "recover", from: "help" }) : undefined
        }
      />,
    );

  if (step.kind === "recover")
    return frame(
      <RecoveryStartStep
        busy={busy === "recover"}
        email={email}
        error={error}
        onBack={() => backTo(step.from === "help" ? { kind: "help" } : { kind: "identify" })}
        onEmail={(v) => {
          setEmail(v);
          setError(null);
        }}
        onSend={() => void sendRecoveryCode(email, step.from)}
      />,
    );

  if (step.kind === "recover-code")
    return frame(
      <RecoveryCodeStep
        busy={busy === "recover-code" || busy === "recover"}
        code={code}
        email={step.email}
        error={error}
        sentAt={step.sentAt}
        status={codeStatus}
        onBack={() => backTo({ kind: "recover", from: step.from })}
        onCode={(v) => {
          setCode(v);
          setError(null);
          setCodeStatus("idle");
        }}
        onResend={() => void sendRecoveryCode(step.email, step.from)}
        onVerify={(v) => void confirmRecoveryCode(step, v)}
      />,
    );

  if (step.kind === "sso" && realm.status === "found")
    return frame(
      <SsoStep
        busy={busy}
        email={step.email}
        label={step.label}
        realm={realm}
        required={step.required}
        onBack={() => backTo({ kind: "identify" })}
        onChange={() => {
          setEmail(step.email);
          backTo({ kind: "identify" });
        }}
        onContinue={() => goSso(step.startUrl, "sso")}
        onDifferent={() => {
          setEmail("");
          backTo({ kind: "identify" });
        }}
        onHelp={() => setStep({ kind: "help" })}
        onOther={() => void identify(step.email, { discovery: false })}
      />,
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
        rememberDays={rememberDays}
        trust={trust}
        onBack={() => backTo(ways.console ? { kind: "method", ...chosen } : { kind: "identify" })}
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
        onCantUse={
          recoveryOn && ways.console
            ? () => {
                setEmail(step.email);
                backTo({ kind: "recover", from: "two-factor" });
              }
            : undefined
        }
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

  // The Turnstile check for password sign-in (ACA-2952 wave 2): above "Sign in".
  const passwordTurnstile = (
    <TurnstileField
      action="password-sign-in"
      mode={passwordCaptcha}
      resetKey={passwordReset}
      onToken={setPasswordToken}
    />
  );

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
        plan={methodPlan({
          methods: allowed.methods,
          providers: allowed.providers,
          quick,
          password: ways.password,
        })}
        passwordTurnstile={passwordTurnstile}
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
  // Officials (board AuthRealmSignIn D): single sign-on, or a passkey for an invited reviewer.
  if (realm.status === "found" && realm.kind === "authority")
    return frame(
      <AuthorityStep
        busy={busy}
        email={email}
        error={error}
        inputRef={emailRef}
        notice={notice}
        realm={realm}
        ways={ways}
        onEmail={(v) => {
          setEmail(v);
          setError(null);
          setNotice(null);
        }}
        onHelp={() => setStep({ kind: "help" })}
        onPasskey={() => void officialPasskey()}
        onSso={(key) =>
          goSso(identity.ssoStartUrl({ connection: key, host: realm.host ?? "" }), `sso:${key}`)
        }
      />,
    );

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
      showApple={allowed.providers.includes("apple")}
      showGoogle={allowed.providers.includes("google")}
      signupClosed={signupClosed}
      uaePassUpgrade={uaePassUpgrade}
      notice={notice}
      onEmail={(v) => {
        setEmail(v);
        setError(null);
        setNotice(null);
      }}
      showFind={realm.status !== "found" || realm.kind === "academy"}
      showPasskey={ways.passkey}
      // An organization's page (board AuthRealmSignIn B) says where the email leads, and whom the
      // passkey is for.
      continueHint={
        realm.status === "found" &&
        realm.kind === "organization" &&
        (realm.discovery || ways.sso.length > 0)
          ? t("auth.realm.organization.ssoNext")
          : null
      }
      passkeyHint={
        realm.status === "found" && realm.kind === "organization"
          ? // Single sign-on only: the passkey is its owners' break-glass (CTO ruling, 28 Nov).
            ways.ssoOnly
            ? t("auth.realm.organization.breakGlass")
            : t("auth.realm.organization.passkeyFor", { name: named })
          : null
      }
      showSignUp={realm.status !== "found" || realm.kind === "academy"}
      onFind={() => setStep({ kind: "find" })}
      onHelp={() => setStep({ kind: "help" })}
      onPasskey={() => void complete("passkey", anonymous)}
      onSocial={(p) => void signInSocial(p)}
      onSubmit={() => {
        if (email.trim()) void identify(email.trim());
        else setError(t("auth.signIn.error.email"));
      }}
    />,
  );
}
