import { useSignupAvailability, useStartJourney } from "@academorix/api/react";
import { isAcademyPlanId, isSelfServePlan } from "@academorix/domain";
import { ArrowLeft, CircleCheck, Rocket } from "@gravity-ui/icons";
import { Button, Card, Link, Spinner } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router";

import { rememberPlanIntent } from "@/components/onboarding/plan-intent";
import { AccountStep } from "@/components/signup/account-step";
import { AcademyStep } from "@/components/signup/academy-step";
import { SignupProgress, SignupShell, type SignupStepId } from "@/components/signup/signup-shell";
import { readPending, writePending, type PendingSignup } from "@/components/signup/pending";
import { VerifyStep } from "@/components/signup/verify-step";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { INVITE_PATH, pendingInvite, rememberInvite } from "@/functions/invite-flow.function";
import { landingUrl } from "@/functions/landing.function";

/*
 * /sign-up — self-serve sign-up: a 15-day free trial with every Pro feature and no card
 * (owner decision 2026-10-03; there is no Free plan), outside the console gate:
 *
 *   1. account   name, work email, password (≥ 12) or "email me a link" → registerAccount
 *   2. verify    "check your inbox" + resend. Better Auth's link completes it: it signs the
 *                browser in (HttpOnly cookie) and redirects to /sign-up?verified=1 — on
 *                whichever device opened it. That device: signed in → "Email confirmed" and
 *                on to the academy; no session (an in-app mail browser that drops cookies) →
 *                "Email confirmed, go back to where you started or sign in here" — never an
 *                error. The tab that started polls its sign-up claim and continues by itself
 *                (verify-step.tsx). Dev shortcut (local backend only): open the last link here.
 *   3. academy   name, sports, country, language, workspace slug (live availability) →
 *                createAcademy (a 15-day Pro trial; the session enters the new academy)
 *   4. done      then a FULL page load of /?welcome=1, so the console session loads fresh.
 *
 * `?plan=starter|pro|business` (from the pricing page) still starts the trial — the plan is
 * chosen in Settings → Plan before the trial ends; `?plan=enterprise` (or an unknown plan) shows
 * "This plan starts with a demo" with the trial as the alternative. The
 * console session is NOT used before the academy exists: an academy-less account has no
 * console role yet (console-session.tsx leaves /sign-up alone).
 */

export default function SignUpPage() {
  const [params] = useSearchParams();
  const planParam = params.get("plan");
  const verified = params.get("verified") === "1";
  const navigate = useNavigate();
  const { t } = useI18n();
  // A staff invitee (`?invite=1` from the invite page or their verification link; a flag, the
  // invite itself is the browser's httpOnly cookie, ACA-2144): after the account is verified they
  // go back to the invite, never on to creating an academy.
  const inviteParam = params.get("invite");
  useEffect(() => {
    if (inviteParam) rememberInvite();
  }, [inviteParam]);
  // The plan picked on the pricing page pre-selects onboarding's plan step.
  useEffect(() => rememberPlanIntent(planParam), [planParam]);
  const afterAccount = () => {
    if (inviteParam || pendingInvite()) void navigate(INVITE_PATH, { replace: true });
    else setStep("academy");
  };

  const [pending, setPending] = useState<PendingSignup | null>(() =>
    verified ? null : readPending(),
  );
  // `?step=academy`: signed in and verified but no academy yet (sign-in sends such accounts here),
  // so sign-up resumes at step 3 instead of asking for an account that already exists.
  const resumeAcademy = params.get("step") === "academy";
  const [step, setStep] = useState<SignupStepId>(() =>
    resumeAcademy ? "academy" : verified || readPending() ? "verify" : "account",
  );
  const [created, setCreated] = useState<string | null>(null);
  // The academy step needs a session. A founder opening the invite link signed out (the link
  // carries no credential) goes to sign-in first; sign-in sends an academy-less account back here.
  const [sessionChecked, setSessionChecked] = useState(!resumeAcademy);
  useEffect(() => {
    if (!resumeAcademy) return;
    let live = true;
    identity
      .session()
      .then((s) => {
        if (!live) return;
        if (s === null) void navigate("/sign-in", { replace: true });
        else setSessionChecked(true);
      })
      // Unreachable server: show the step; creating the academy reports the failure itself.
      .catch(() => live && setSessionChecked(true));
    return () => {
      live = false;
    };
  }, [resumeAcademy, navigate]);
  // Invite-only (staging, production): no account form; invited people sign in instead.
  const availability = useSignupAvailability();
  const closed = availability.data?.open === false;
  // The password chosen in step 1, kept in memory only (never storage, a URL or a log) so this
  // tab can sign itself in once the address is verified on another device. Cleared once used.
  const password = useRef<string | null>(null);

  const remember = (p: PendingSignup | null) => {
    writePending(p);
    setPending(p);
  };

  // Enterprise is sold through a demo; every other plan starts with the trial.
  if (planParam && !isSelfServePlan(planParam))
    return <DemoPlan plan={isAcademyPlanId(planParam) ? planParam : null} />;

  if (!sessionChecked)
    return (
      <SignupShell>
        <div className="flex justify-center p-8">
          <Spinner aria-label={t("console.signup.checkingSession")} />
        </div>
      </SignupShell>
    );

  return (
    <SignupShell wide={step === "academy"}>
      <SignupProgress current={step} />
      {step === "account" ? (
        <>
          <AlreadySignedIn />
          {closed ? (
            <InviteOnly />
          ) : (
            <AccountStep
              onRegistered={(p, pw) => {
                password.current = pw;
                remember(p);
                setStep("verify");
              }}
            />
          )}
        </>
      ) : step === "verify" ? (
        verified ? (
          <ReturnedVerified onVerified={afterAccount} />
        ) : pending ? (
          <VerifyStep
            pending={pending}
            takePassword={() => {
              const pw = password.current;
              password.current = null;
              return pw;
            }}
            onRestart={() => {
              password.current = null;
              remember(null);
              setStep("account");
            }}
            onSignedIn={() => {
              password.current = null;
              afterAccount();
            }}
          />
        ) : null
      ) : step === "academy" ? (
        <AcademyStep
          onCreated={(name) => {
            remember(null);
            setCreated(name);
            setStep("done");
          }}
        />
      ) : (
        <Done name={created ?? ""} />
      )}
    </SignupShell>
  );
}

/** Sign-up is closed: say so, point invited people to sign in, and offer the demo. */
function InviteOnly() {
  const { t } = useI18n();
  return (
    <Card className="space-y-4 p-5" data-testid="signup-invite-only">
      <div className="space-y-2" role="status">
        <h1 className="type-h3">{t("console.signup.closed.title")}</h1>
        <p className="type-small text-muted">{t("console.signup.closed.body")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <RouterLink className="button button--primary" to="/sign-in">
          {t("console.signup.closed.signIn")}
        </RouterLink>
        <a className="button button--secondary" href={landingUrl("/demo")}>
          {t("console.signup.closed.demo")}
        </a>
      </div>
    </Card>
  );
}

/** Someone already signed in lands on /sign-up: offer the console, or signing out first. */
function AlreadySignedIn() {
  const { t } = useI18n();
  const { signOut } = useConsoleSession();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    identity
      .session()
      .then((s) => live && setSignedIn(s !== null))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!signedIn) return null;
  return (
    <Card className="space-y-3 p-4" role="status">
      <div>
        <p className="font-semibold">{t("console.signup.signedIn.title")}</p>
        <p className="type-small text-muted">{t("console.signup.signedIn.body")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onPress={() => window.location.assign("/")}>
          {t("console.signup.signedIn.open")}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void signOut().finally(() => setSignedIn(false))}
        >
          {t("console.signup.signedIn.signOut")}
        </Button>
      </div>
    </Card>
  );
}

/**
 * Back from Better Auth's verification link (`?verified=1`) — on whichever device opened it. The
 * link only lands here after a successful verification, so this never shows an error: signed in
 * (the usual case — Better Auth's auto sign-in set the cookie) → "Email confirmed" and on to the
 * academy; no session (an in-app mail browser that blocks cookies, or a different browser) →
 * "go back to the device where you started — it continues by itself — or sign in here".
 */
function ReturnedVerified({ onVerified }: { onVerified: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "confirmed" | "elsewhere">("checking");
  const next = useRef(onVerified);
  useEffect(() => {
    next.current = onVerified;
  }, [onVerified]);
  useEffect(() => {
    let live = true;
    identity
      .session()
      .then((s) => live && setState(s ? "confirmed" : "elsewhere"))
      .catch(() => live && setState("elsewhere"));
    return () => {
      live = false;
    };
  }, []);
  const proceed = useCallback(() => {
    void navigate("/sign-up", { replace: true });
    next.current();
  }, [navigate]);
  useEffect(() => {
    if (state !== "confirmed") return;
    const id = window.setTimeout(proceed, 1500);
    return () => window.clearTimeout(id);
  }, [state, proceed]);

  if (state === "checking")
    return (
      <Card className="flex items-center gap-3 p-5" role="status">
        <Spinner aria-hidden size="sm" />
        <span>{t("console.signup.verify.verifying")}</span>
      </Card>
    );
  return (
    <Card className="space-y-4 p-5" data-testid="signup-verified">
      <div aria-live="polite" className="space-y-2" role="status">
        <CircleCheck aria-hidden className="size-8 text-success" />
        <h1 className="type-h3">{t("console.signup.verify.confirmedTitle")}</h1>
        <p className="type-small text-muted">
          {state === "confirmed"
            ? t("console.signup.verify.confirmedContinue")
            : t("console.signup.verify.confirmedElsewhere")}
        </p>
      </div>
      {state === "confirmed" ? (
        <Button fullWidth onPress={proceed}>
          {t("console.signup.verify.continue")}
        </Button>
      ) : (
        <Button variant="secondary" onPress={() => void navigate("/sign-in")}>
          {t("console.signup.verify.signInHere")}
        </Button>
      )}
    </Card>
  );
}

/**
 * Step 4 — start the founder's two onboarding journeys (spec 045: the academy's essentials,
 * then their own preferences), then a full page load of the academy wizard, so the console
 * session and the new academy load fresh. If starting fails, the dashboard still opens.
 */
const FIRST_RUN = "/onboarding/academy";
function Done({ name }: { name: string }) {
  const { t } = useI18n();
  const start = useStartJourney();
  const startRef = useRef(start.mutateAsync);
  useEffect(() => {
    let live = true;
    const go = (to: string) => live && window.location.assign(to);
    const started = Promise.all([
      startRef.current({ journey: "academy" }),
      startRef.current({ journey: "personal" }),
    ]);
    const id = window.setTimeout(() => {
      started.then(() => go(FIRST_RUN)).catch(() => go("/?welcome=1"));
    }, 1800);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, []);
  return (
    <Card className="space-y-4 p-6 text-center" role="status">
      <CircleCheck aria-hidden className="mx-auto size-10 text-success" />
      <div className="space-y-1">
        <h1 className="type-h3">{t("console.signup.done.title", { name })}</h1>
        <p className="type-small text-muted">{t("console.signup.done.body")}</p>
      </div>
      <Button fullWidth onPress={() => window.location.assign(FIRST_RUN)}>
        {t("console.signup.done.open")}
      </Button>
    </Card>
  );
}

/** `?plan=enterprise` (or an unknown plan) — sold through "Book a demo"; or start the trial. */
function DemoPlan({ plan }: { plan: string | null }) {
  const { t, locale } = useI18n();
  const demo = landingUrl(
    `${locale === "ar" ? "/ar" : ""}/demo${plan ? `?plan=${encodeURIComponent(plan)}` : ""}`,
  );
  return (
    <SignupShell>
      <Card className="space-y-4 p-5" data-testid="demo-plan">
        <Rocket aria-hidden className="size-7 text-accent" />
        <div className="space-y-1">
          <h1 className="type-h3">{t("console.signup.demo.title")}</h1>
          <p className="type-small text-muted">{t("console.signup.demo.body")}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <a className="button button--primary w-full justify-center sm:w-auto" href={demo}>
            {t("console.signup.demo.book")}
          </a>
          <RouterLink
            className="button button--secondary w-full justify-center sm:w-auto"
            to="/sign-up"
          >
            {t("console.signup.demo.startFree")}
          </RouterLink>
        </div>
        <p className="type-small text-muted">
          {t("console.signup.haveAccount")}{" "}
          <RouterLink className="text-link underline-offset-4 hover:underline" to="/sign-in">
            {t("console.signup.signIn")}
          </RouterLink>
        </p>
      </Card>
      <p className="text-center">
        <Link className="type-small inline-flex items-center gap-1" href={landingUrl("/pricing")}>
          <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
          {t("console.signup.demo.backToPricing")}
        </Link>
      </p>
    </SignupShell>
  );
}
