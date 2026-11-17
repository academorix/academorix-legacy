import { isApiError, type DemoAccount } from "@academorix/api";
import { useTrack } from "@academorix/analytics/react";
import {
  themingKeys,
  useApi,
  useDemoAccounts,
  useFlag,
  useSignupAvailability,
} from "@academorix/api/react";
import {
  isIdentityError,
  isUaePassSop1Error,
  passkeyErrorName,
  routeLookup,
  uaePassAuthorizationParams,
  validateTenantSwitch,
  type SignInMethod,
  type SocialProvider,
} from "@academorix/identity";
import { readTenantTheme } from "@academorix/theming";
import {
  ArrowLeft,
  ArrowRight,
  Envelope,
  Fingerprint,
  ShieldExclamation,
  Smartphone,
} from "@gravity-ui/icons";
import { Button, Card, Checkbox, FieldError, Input, Label, Link, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { authErrors } from "@/components/auth/field-errors";
import { GOOGLE_CLIENT_ID, useGoogleOneTap } from "@/components/auth/google-one-tap";
import { clearDeviceStationSignOutNote, deviceStationSignOutNote } from "@/lib/kiosk-guard";
import { OtpField } from "@/components/auth/otp-field";
import { AppleMark, GoogleMark } from "@/components/auth/social-icons";
import { isDesktop } from "@/lib/desktop-env";
import { UaePassButton } from "@/components/auth/uae-pass-button";
import { WorkspaceLogo, WorkspacePicker } from "@/components/dashboard/workspace/workspace-picker";
import { PasswordField } from "@/components/password-field";
import { useAuthAcademy } from "@/lib/auth-branding";
import { safeNext, useConsoleSession, type ConsoleSignIn } from "@/lib/console-session";
import { useTheme } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import { isNetworkFailure } from "@/lib/network-error";
import { markUaePassSession } from "@/lib/uae-pass-session";
import { lookupWorkspaces, markWorkspaceActive, type Workspace } from "@/lib/workspace-directory";
import {
  afterSignInUrl,
  currentCustomDomainHint,
  currentWorkspaceHint,
} from "@/lib/workspace-host";
import { Notice } from "@/components/platform";

// Desktop app only: its screen and its words load with it.
const DesktopBrowserSignIn = lazy(() => import("@/components/auth/desktop-browser-sign-in"));

/*
 * Workspace-style sign-in (identifier first), in the Auth Frame (spec 044):
 *   1. email      → look up the academies the account belongs to
 *   2. workspace  → pick one (skipped with exactly one, or when the subdomain /
 *                   `?workspace=` hint names one you belong to)
 *   3. method     → password (with the eye toggle) · passkey · magic link
 *   4. two-factor → a TOTP or a backup code, when the account has two-step verification on
 *   5. session    → the active tenant comes from the SESSION after a membership check,
 *                   never from the host; then back to `?next=`.
 *
 * Every step goes through `@academorix/identity` (`lookup` → `routeLookup` → `signIn*`, Better
 * Auth). The live lookup never discloses an account's academies (no enumeration): it answers no
 * workspaces, so the method step runs without one and the academy comes from the session's
 * memberships after sign-in (`me`). The magic link is emailed and signs this browser in when
 * opened (it returns to this page with the same `next`).
 *
 * Local development only: the dev seed's accounts are listed under the form
 * (`useDemoAccounts` — the backend's local-only endpoint; empty everywhere else).
 */

/** `workspace` is null when the lookup didn't disclose one (the session decides). */
type Chosen = { email: string; workspace: Workspace | null; workspaces: readonly Workspace[] };
type Step =
  | { kind: "identify" }
  | { kind: "workspace"; email: string; workspaces: readonly Workspace[] }
  | ({ kind: "method" } & Chosen)
  | ({ kind: "magic-sent"; sentAt: number } & Chosen)
  | ({ kind: "two-factor"; factor: "totp" | "backup_code" } & Chosen)
  | { kind: "passkey-offer" }
  | { kind: "find" };

type StepScreen = "email" | "workspace" | "method" | "magic_sent" | "two_factor" | "backup_code";
type StepMethod =
  | "password"
  | "passkey"
  | "magic_link"
  | "social"
  | "totp"
  | "backup_code"
  | "none";

const RESEND_AFTER_S = 30;
/** "No thanks" on the one-time passkey offer is remembered on this browser for good. */
const OFFER_DISMISSED_KEY = "academorix.console.passkeyOffer.dismissed";

const offerDismissed = () => {
  try {
    return window.localStorage.getItem(OFFER_DISMISSED_KEY) === "1";
  } catch {
    return true; // storage blocked: never nag
  }
};

/** After a password sign-in: offer a passkey if this browser can make one and none exists. */
async function passkeyOfferDue(): Promise<boolean> {
  if (offerDismissed() || typeof window.PublicKeyCredential === "undefined") return false;
  try {
    const available =
      (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()) ?? false;
    return available && (await identity.listPasskeys()).length === 0;
  } catch {
    return false;
  }
}

/**
 * The desktop app's window is not a web origin: a passkey fails in it (NotAllowedError), a
 * provider's page and an emailed link finish in the browser, and the API's session cookie
 * cannot belong to it, so no method can finish in the window. The app therefore never shows
 * this page's methods at any step: its one action is "Sign in with your browser"
 * (`components/auth/desktop-browser-sign-in.tsx`).
 */
export default function SignInPage() {
  if (isDesktop())
    return (
      <Suspense fallback={null}>
        <DesktopBrowserSignIn />
      </Suspense>
    );
  return <WebSignInPage />;
}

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
  const demo = useDemoAccounts();
  const academy = useAuthAcademy();
  // Sign-up closed: a social sign-in for an unknown account ends in "you need an invitation".
  const signupClosed = useSignupAvailability().data?.open === false;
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
  const [step, setStep] = useState<Step>({ kind: "identify" });
  const [email, setEmail] = useState(typeof carried === "string" ? carried : "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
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
  const codeRef = useRef<HTMLInputElement>(null);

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
  // full load, so the Worker (worker/custom-host.ts) starts it.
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

  // Spec 044, 10.2: an error moves focus to the field it is about.
  useEffect(() => {
    if (!error) return;
    if (step.kind === "identify") emailRef.current?.focus();
    if (step.kind === "two-factor") codeRef.current?.focus();
  }, [error, step.kind]);

  async function identify(address: string) {
    setBusy("identify");
    setError(null);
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
      if (route.next === "app_only" && route.firstName) setAppOnly(route.firstName);
      else if (route.next === "not_found" && result.audience === "unknown")
        // The server doesn't disclose academies before sign-in: prove the account first.
        setStep({ kind: "method", email: address, workspace: null, workspaces: [] });
      else if (route.next === "app_only" || route.next === "not_found")
        setError(t("auth.signIn.error.credentials"));
      else if (route.next === "method")
        setStep({ kind: "method", email: address, workspace: route.workspace, workspaces });
      else setStep({ kind: "workspace", email: address, workspaces });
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
  async function enter(target: Chosen, viaPassword = false) {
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
      feedTheme({ tenantId: view.tenantId, tenantInput: readTenantTheme(view.theme) });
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
  async function complete(method: "password" | "passkey", target: Chosen) {
    setBusy(method);
    setError(null);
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
        setStep({ kind: "two-factor", factor: "totp", ...target });
        step$("two_factor", "totp", "shown");
      } else if (r.reason === "passkey") {
        // Spec 044, 4.3: back on the method step, with the browser's reason.
        setError(t(`auth.passkey.error.${r.errorName}`));
      } else if (r.reason === "cancelled") {
        // Spec 044, 4.3: a closed passkey prompt falls back to the method step.
        setError(t("auth.signIn.error.passkeyCancelled"));
      } else if (r.reason === "network") setError(t("auth.error.network"));
      else if (r.reason === "no_console") setError(t("auth.signIn.useMobile", { name: r.name }));
      else if (r.reason === "unknown_account") setError(t("auth.signIn.error.credentials"));
      else setError("message" in r ? r.message : t("auth.signIn.error.generic"));
      return;
    }
    step$("method", method, "success");
    await enter(target, method === "password");
  }

  async function verifyCode(target: Chosen, factor: "totp" | "backup_code", value = code) {
    if (!value.trim()) return setError(t("auth.twoFactor.empty"));
    setBusy("two-factor");
    setError(null);
    const r = await completeTwoFactor({ factor, code: value, trustDevice: trust });
    setBusy(null);
    const screen = factor === "totp" ? "two_factor" : "backup_code";
    if (!r.ok) {
      step$(screen, factor, "failure");
      setError(
        r.reason === "rate_limited"
          ? t("auth.twoFactor.rateLimited")
          : r.reason === "invalid_code"
            ? t("auth.twoFactor.invalid")
            : r.reason === "no_console"
              ? t("auth.signIn.useMobile", { name: r.name })
              : r.reason === "network"
                ? t("auth.error.network")
                : t("auth.signIn.error.generic"),
      );
      return;
    }
    step$(screen, factor, "success");
    await enter(target, true);
  }

  async function sendMagicLink(target: Chosen) {
    setError(null);
    setBusy("magic");
    try {
      await identity.requestMagicLink({
        email: target.email,
        // Back to this page with the same destination (spec 044, 1.5).
        callbackURL: `${window.location.origin}/sign-in${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`,
      });
      step$("magic_sent", "magic_link", "shown");
      setStep({ kind: "magic-sent", sentAt: Date.now(), ...target });
    } catch (e) {
      step$("method", "magic_link", "failure");
      setError(t(isNetworkFailure(e) ? "auth.error.network" : "auth.signIn.error.magicLink"));
    } finally {
      setBusy(null);
    }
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
  const anonymous: Chosen = { email: "", workspace: null, workspaces: [] };
  const identifying = step.kind === "identify" && status !== "ready";
  useGoogleOneTap(identifying && !afterStation && Boolean(GOOGLE_CLIENT_ID), (idToken) => {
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
  });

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

  const back = (to: Step) => (
    <Button
      size="sm"
      variant="ghost"
      onPress={() => {
        setError(null);
        setStep(to);
      }}
    >
      <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      {t("auth.signIn.back")}
    </Button>
  );

  const frame = (children: React.ReactNode) => (
    <AuthFrame context="signin" docTitle={t("auth.signIn.docTitle")}>
      <div className="space-y-2">
        <h1 className="type-title text-[28px] leading-none italic">{t("auth.signIn.title")}</h1>
        <p className="type-small text-muted">{t("auth.signIn.subtitle")}</p>
      </div>
      {children}
    </AuthFrame>
  );

  if (step.kind === "passkey-offer") return frame(<PasskeyOffer onDone={proceed} />);

  if (step.kind === "find")
    return frame(
      <FindYourAcademy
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
      <Card className="space-y-4 p-5">
        <div className="space-y-2">
          {back({ kind: "identify" })}
          <div>
            <h2 className="type-h3">{t("auth.signIn.chooseAcademy")}</h2>
            <p className="type-small text-muted" dir="ltr">
              {step.email}
            </p>
          </div>
        </div>
        <WorkspacePicker
          workspaces={step.workspaces}
          onPick={(w) =>
            setStep({
              kind: "method",
              email: step.email,
              workspace: w,
              workspaces: step.workspaces,
            })
          }
        />
      </Card>,
    );

  if (step.kind === "two-factor") {
    const chosen: Chosen = {
      email: step.email,
      workspace: step.workspace,
      workspaces: step.workspaces,
    };
    const totp = step.factor === "totp";
    return frame(
      <Card className="space-y-5 p-5" data-testid="two-factor">
        <div className="space-y-3">
          {back({ kind: "method", ...chosen })}
          <div className="min-w-0">
            <h2 className="type-h3">
              {t(totp ? "auth.twoFactor.title" : "auth.twoFactor.backupTitle")}
            </h2>
            <p className="type-small text-muted">
              {t(totp ? "auth.twoFactor.body" : "auth.twoFactor.backupBody")}
            </p>
          </div>
        </div>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void verifyCode(chosen, step.factor);
          }}
        >
          <OtpField
            autoFocus
            errorMessage={error}
            inputRef={codeRef}
            kind={totp ? "totp" : "backup"}
            label={t(totp ? "auth.twoFactor.code" : "auth.twoFactor.backupCode")}
            value={code}
            onChange={(v) => {
              setCode(v);
              setError(null);
            }}
            onComplete={(v) => void verifyCode(chosen, step.factor, v)}
          />
          <Checkbox isSelected={trust} onChange={setTrust}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="type-small">{t("auth.twoFactor.trust")}</span>
            </Checkbox.Content>
          </Checkbox>
          <Button fullWidth isPending={busy === "two-factor"} type="submit">
            {t("auth.twoFactor.verify")}
          </Button>
        </form>
        <Button
          fullWidth
          size="sm"
          variant="ghost"
          onPress={() => {
            setCode("");
            setError(null);
            const factor = totp ? "backup_code" : "totp";
            step$(factor === "totp" ? "two_factor" : "backup_code", factor, "shown");
            setStep({ ...step, factor });
          }}
        >
          {t(totp ? "auth.twoFactor.useBackup" : "auth.twoFactor.useApp")}
        </Button>
      </Card>,
    );
  }

  if (step.kind === "method" || step.kind === "magic-sent") {
    const w = step.workspace;
    const chosen: Chosen = { email: step.email, workspace: w, workspaces: step.workspaces };
    return frame(
      <Card className="space-y-5 p-5">
        <div className="space-y-3">
          {back(
            step.workspaces.length > 1
              ? { kind: "workspace", email: step.email, workspaces: step.workspaces }
              : { kind: "identify" },
          )}
          {w ? (
            <div className="flex min-w-0 items-center gap-3">
              <WorkspaceLogo size={36} workspace={w} />
              <div className="min-w-0">
                <h2 className="truncate font-semibold">{w.name}</h2>
                <p className="type-small truncate text-muted">
                  <span dir="ltr">{step.email}</span> ·{" "}
                  {t.dynamic(`console.shell.role.${w.role}`, w.role)}
                </p>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <h2 className="type-h3">{t("auth.signIn.heading")}</h2>
              <p className="type-small truncate text-muted" dir="ltr">
                {step.email}
              </p>
            </div>
          )}
        </div>

        {step.kind === "magic-sent" ? (
          <MagicSent
            email={step.email}
            sentAt={step.sentAt}
            onResend={() => void sendMagicLink(chosen)}
          />
        ) : (
          <>
            <form
              noValidate
              className="space-y-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (!password) return setError(t("auth.signIn.error.password"));
                void complete("password", chosen);
              }}
            >
              <PasswordField
                autoFocus
                autoComplete="current-password"
                errorMessage={error}
                isInvalid={Boolean(error)}
                label={t("auth.signIn.password")}
                name="password"
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  setError(null);
                }}
              />
              {/* The email travels in router state, never in the URL. */}
              <p className="text-end">
                <Link
                  className="type-small"
                  href="/forgot-password"
                  routerOptions={{ state: { email: chosen.email } }}
                >
                  {t("console.passwordReset.forgotLink")}
                </Link>
              </p>
              <Button fullWidth isPending={busy === "password"} type="submit">
                {t("auth.signIn.submit")}
              </Button>
            </form>
            <div aria-hidden className="flex items-center gap-3 text-muted">
              <span className="h-px flex-1 bg-separator" />
              <span className="type-caption">{t("auth.signIn.or")}</span>
              <span className="h-px flex-1 bg-separator" />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {!quick && methods.includes("passkey") ? (
                <Button
                  fullWidth
                  isPending={busy === "passkey"}
                  variant="secondary"
                  onPress={() => void complete("passkey", chosen)}
                >
                  <Fingerprint aria-hidden className="size-4" />
                  {t("auth.signIn.passkey")}
                </Button>
              ) : null}
              {methods.includes("magic_link") ? (
                <Button
                  fullWidth
                  isPending={busy === "magic"}
                  variant="secondary"
                  onPress={() => void sendMagicLink(chosen)}
                >
                  <Envelope aria-hidden className="size-4" />
                  {t("auth.signIn.magicLink")}
                </Button>
              ) : null}
              {providers
                // With the quick methods on, Google and Apple sit above the email field instead.
                .filter((p) => !quick || p === "uaepass")
                .map((p) =>
                  p === "uaepass" ? (
                    <div className="space-y-1" key={p}>
                      <UaePassButton isPending={busy === p} onPress={() => void signInSocial(p)} />
                      <p className="type-caption text-muted">{t("identity.uaePass.consent")}</p>
                    </div>
                  ) : (
                    <Button
                      fullWidth
                      key={p}
                      isPending={busy === p}
                      variant="secondary"
                      onPress={() => void signInSocial(p)}
                    >
                      {p === "google" ? (
                        <GoogleMark className="size-4" />
                      ) : (
                        <AppleMark className="size-4" />
                      )}
                      {t(p === "google" ? "auth.signIn.google" : "auth.signIn.apple")}
                    </Button>
                  ),
                )}
            </div>
          </>
        )}
      </Card>,
    );
  }

  // --- identify ---
  const consoleAccounts = (demo.data ?? []).filter((a: DemoAccount) => a.consoleRole);
  return frame(
    <>
      <Card className="p-5">
        {noAccount ? (
          <Notice
            className="mb-4"
            data-testid="social-no-account"
            icon={Envelope}
            kind="info"
            role="alert"
          >
            {signupClosed ? (
              <>
                <span className="font-semibold">{t("auth.signIn.inviteOnlyTitle")}</span>{" "}
                {t("auth.signIn.inviteOnlyBody")}
              </>
            ) : (
              t("auth.signIn.error.socialNoAccount")
            )}
          </Notice>
        ) : null}
        {quick ? (
          <>
            <div className="space-y-2" data-testid="quick-sign-in">
              {providers.includes("google") ? (
                <Button
                  fullWidth
                  isPending={busy === "google"}
                  variant="secondary"
                  onPress={() => void signInSocial("google")}
                >
                  <GoogleMark className="size-4" />
                  {t("auth.signIn.google")}
                </Button>
              ) : null}
              {providers.includes("apple") ? (
                <Button
                  fullWidth
                  isPending={busy === "apple"}
                  variant="secondary"
                  onPress={() => void signInSocial("apple")}
                >
                  <AppleMark className="size-4" />
                  {t("auth.signIn.apple")}
                </Button>
              ) : null}
              <Button
                fullWidth
                isPending={busy === "passkey"}
                variant="secondary"
                onPress={() => void complete("passkey", anonymous)}
              >
                <Fingerprint aria-hidden className="size-4" />
                {t("auth.signIn.passkey")}
              </Button>
            </div>
            <div aria-hidden className="my-4 flex items-center gap-3 text-muted">
              <span className="h-px flex-1 bg-separator" />
              <span className="type-caption">{t("auth.signIn.or")}</span>
              <span className="h-px flex-1 bg-separator" />
            </div>
          </>
        ) : null}
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) void identify(email.trim());
            else setError(t("auth.signIn.error.email"));
          }}
        >
          <TextField
            fullWidth
            isInvalid={Boolean(error)}
            isRequired
            name="email"
            type="email"
            value={email}
            onChange={(v) => {
              setEmail(v);
              setError(null);
              setAppOnly(null);
            }}
          >
            <Label>{t("auth.signIn.email")}</Label>
            <Input
              ref={emailRef}
              autoComplete="username webauthn"
              dir="ltr"
              placeholder="you@academy.com" /* i18n-ignore: example address */
            />
            <FieldError>{error}</FieldError>
          </TextField>
          <Button fullWidth isPending={busy === "identify"} type="submit">
            {t("auth.signIn.continue")}
          </Button>
        </form>
        {!quick ? (
          <Button
            fullWidth
            className="mt-3"
            isPending={busy === "passkey"}
            variant="secondary"
            onPress={() => void complete("passkey", anonymous)}
          >
            <Fingerprint aria-hidden className="size-4" />
            {t("auth.signIn.passkey")}
          </Button>
        ) : null}
        <p className="mt-4 text-center">
          <Link className="type-small" onPress={() => setStep({ kind: "find" })}>
            {t("auth.signIn.findAcademy")}
          </Link>
        </p>

        {appOnly ? (
          <Notice
            className="mt-4"
            icon={Smartphone}
            kind="info"
            title={t("auth.signIn.appOnlyTitle", { name: appOnly })}
          >
            {t("auth.signIn.appOnlyBody")}
          </Notice>
        ) : null}

        {uaePassUpgrade ? (
          <Notice
            className="mt-4"
            icon={ShieldExclamation}
            kind="warning"
            title={t("identity.uaePass.sop1.title")}
          >
            {t("identity.uaePass.sop1.body")}
          </Notice>
        ) : null}
      </Card>

      <p className="type-small text-center text-muted">
        {t("auth.signIn.noAccount")}{" "}
        <RouterLink
          className="font-semibold text-link underline-offset-4 hover:underline"
          to="/sign-up"
        >
          {t("auth.signIn.createAcademy")}
        </RouterLink>
      </p>

      {consoleAccounts.length === 0 ? null : (
        <section aria-labelledby="demo-accounts" className="space-y-2">
          <h2 className="type-label text-muted" id="demo-accounts">
            {t("mobile.auth.devSeed.title")}
          </h2>
          <ul className="space-y-2">
            {consoleAccounts.map((a) => (
              <li key={a.email}>
                <Button
                  fullWidth
                  className="h-auto justify-between py-3 text-start"
                  isPending={busy === "identify" && email === a.email}
                  variant="secondary"
                  onPress={() => {
                    setEmail(a.email);
                    void identify(a.email);
                  }}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {a.name}
                      {a.consoleRole ? (
                        <span className="type-small ms-2 font-normal text-muted">
                          {t.dynamic(`console.shell.role.${a.consoleRole}`, a.consoleRole)}
                        </span>
                      ) : null}
                    </span>
                    <span className="type-small block truncate font-normal text-muted">
                      {a.email}
                    </span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>,
  );
}

const MAIL_APPS = [
  { id: "gmail", href: "https://mail.google.com/mail/u/0/#inbox", label: "auth.signIn.openGmail" },
  {
    id: "outlook",
    href: "https://outlook.live.com/mail/0/inbox",
    label: "auth.signIn.openOutlook",
  },
] as const;

/** The one-time offer after a password sign-in: create a passkey, or never ask again here. */
function PasskeyOffer({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      await identity.registerPasskey();
      onDone();
    } catch (e) {
      setError(t(`auth.passkey.error.${passkeyErrorName(e)}`));
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-4 p-5" data-testid="passkey-offer">
      <span className="grid size-10 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
        <Fingerprint aria-hidden className="size-5" />
      </span>
      <div className="space-y-1">
        <h2 className="type-h3">{t("auth.passkeyOffer.title")}</h2>
        <p className="type-small text-muted">{t("auth.passkeyOffer.body")}</p>
      </div>
      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <Button fullWidth isPending={busy} onPress={() => void create()}>
        {t("auth.passkeyOffer.create")}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button isDisabled={busy} variant="secondary" onPress={onDone}>
          {t("auth.passkeyOffer.later")}
        </Button>
        <Button
          isDisabled={busy}
          variant="ghost"
          onPress={() => {
            try {
              window.localStorage.setItem(OFFER_DISMISSED_KEY, "1");
            } catch {
              /* storage blocked: the offer is not shown anyway */
            }
            onDone();
          }}
        >
          {t("auth.passkeyOffer.never")}
        </Button>
      </div>
    </Card>
  );
}

/** "Check your email" with a resend that unlocks after 30 seconds (spec 044, 4.4). */
function MagicSent({
  email,
  sentAt,
  onResend,
}: {
  email: string;
  sentAt: number;
  onResend: () => void;
}) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, RESEND_AFTER_S - Math.floor((now - sentAt) / 1000));
  useEffect(() => {
    if (left === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [left]);
  return (
    <div className="space-y-3" data-testid="magic-sent">
      <p className="flex items-start gap-2" role="status">
        <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{t("auth.signIn.magicSent", { email })}</span>
      </p>
      <p className="type-small text-muted">{t("auth.signIn.magicSentHint")}</p>
      <div className="grid grid-cols-2 gap-2">
        {MAIL_APPS.map((m) => (
          <Link
            key={m.id}
            className="justify-center rounded-control border border-separator px-3 py-2 type-small no-underline"
            href={m.href}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t(m.label)}
          </Link>
        ))}
      </div>
      <Button fullWidth isDisabled={left > 0} size="sm" variant="secondary" onPress={onResend}>
        {left > 0
          ? t("auth.signIn.magicResendIn", { seconds: left })
          : t("auth.signIn.magicResend")}
      </Button>
    </div>
  );
}

/**
 * "Find your academy": the academies an account belongs to are never disclosed before sign-in,
 * so this signs in with the email; the academy list comes from the session afterwards.
 */
function FindYourAcademy({
  onBack,
  onFind,
}: {
  onBack: () => void;
  onFind: (email: string) => void;
}) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="space-y-4 p-5">
      <div className="space-y-2">
        <Button size="sm" variant="ghost" onPress={onBack}>
          <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("auth.signIn.back")}
        </Button>
        <h2 className="type-h3">{t("auth.signIn.findAcademy")}</h2>
      </div>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
            return setError(t("auth.signIn.error.email"));
          onFind(email.trim());
        }}
      >
        <p className="type-small text-muted">{t("auth.signIn.findAcademyHint")}</p>
        <TextField
          fullWidth
          isInvalid={Boolean(error)}
          type="email"
          value={email}
          onChange={(v) => {
            setEmail(v);
            setError(null);
          }}
        >
          <Label>{t("auth.signIn.email")}</Label>
          <Input
            autoComplete="email"
            dir="ltr"
            placeholder="you@academy.com" /* i18n-ignore: example address */
          />
          <FieldError>{error}</FieldError>
        </TextField>
        <Button fullWidth type="submit">
          {t("auth.signIn.continue")}
        </Button>
      </form>
    </Card>
  );
}
