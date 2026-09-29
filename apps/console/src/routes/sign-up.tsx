import { isApiError } from "@academorix/api";
import { useVerifyAccount } from "@academorix/api/react";
import { isAcademyPlanId, isSelfServePlan, type AcademyPlanId } from "@academorix/domain";
import { ArrowLeft, CircleCheck, Rocket } from "@gravity-ui/icons";
import { Button, Card, Link, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router";

import { AccountStep } from "@/components/signup/account-step";
import { AcademyStep } from "@/components/signup/academy-step";
import { SignupProgress, SignupShell, type SignupStepId } from "@/components/signup/signup-shell";
import { readPending, writePending, type PendingSignup } from "@/components/signup/pending";
import { VerifyStep } from "@/components/signup/verify-step";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { adoptFixtureSessionToken, identity } from "@/lib/identity";
import { landingUrl } from "@/lib/landing";

/*
 * /sign-up — self-serve sign-up (Free plan), outside the console gate:
 *
 *   1. account   name, work email, password (≥ 12) or "email me a link" → registerAccount
 *   2. verify    "check your inbox" + resend. The link completes it:
 *                  fixture  /sign-up?verify=<token>  → verifyAccount → adopt the session token
 *                  http     Better Auth's own link    → signs the browser in (HttpOnly cookie)
 *                                                      → redirects to /sign-up?verified=1
 *                Dev shortcut (fixture / local backend): open the last "emailed" link here.
 *   3. academy   name, sports, country, language, workspace slug (live availability) →
 *                createAcademy (plan "free"; the session enters the new academy)
 *   4. done      then a FULL page load of /?welcome=1, so the console session (and, on the
 *                fixture, the new blank academy) load fresh.
 *
 * `?plan=` other than a self-serve plan shows "This plan starts with a demo" instead. The
 * console session is NOT used before the academy exists: an academy-less account has no
 * console role yet (console-session.tsx leaves /sign-up alone).
 */

export default function SignUpPage() {
  const [params] = useSearchParams();
  const planParam = params.get("plan");
  const verifyToken = params.get("verify");
  const verified = params.get("verified") === "1";

  const [pending, setPending] = useState<PendingSignup | null>(() =>
    verifyToken || verified ? null : readPending(),
  );
  const [step, setStep] = useState<SignupStepId>(() =>
    verifyToken || verified || readPending() ? "verify" : "account",
  );
  const [created, setCreated] = useState<string | null>(null);

  const remember = (p: PendingSignup | null) => {
    writePending(p);
    setPending(p);
  };

  // A plan that isn't self-serve is sold through a demo.
  if (planParam && !isSelfServePlan(planParam))
    return <DemoPlan plan={isAcademyPlanId(planParam) ? planParam : null} />;

  return (
    <SignupShell wide={step === "academy"}>
      <SignupProgress current={step} />
      {step === "account" ? (
        <>
          <AlreadySignedIn />
          <AccountStep
            onRegistered={(p) => {
              remember(p);
              setStep("verify");
            }}
          />
        </>
      ) : step === "verify" ? (
        verifyToken ? (
          <FixtureVerification token={verifyToken} onVerified={() => setStep("academy")} />
        ) : verified ? (
          <ReturnedVerified onVerified={() => setStep("academy")} />
        ) : pending ? (
          <VerifyStep
            pending={pending}
            onRestart={() => {
              remember(null);
              setStep("account");
            }}
            onSignedIn={() => setStep("academy")}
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

/** Fixture: `/sign-up?verify=<token>` — complete it and adopt the new session. */
function FixtureVerification({ token, onVerified }: { token: string; onVerified: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const verify = useVerifyAccount();
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // StrictMode runs effects twice; the token works once
    ran.current = true;
    verify
      .mutateAsync({ token })
      .then(async (r) => {
        await adoptFixtureSessionToken(r.token);
        void navigate("/sign-up", { replace: true });
        onVerified();
      })
      .catch((e: unknown) =>
        setError(isApiError(e) ? e.message : t("console.signup.verify.failed")),
      );
  }, [token, verify, navigate, onVerified, t]);

  if (error)
    return (
      <Card className="space-y-4 p-5">
        <p className="text-danger" role="alert">
          {error}
        </p>
        <Button variant="secondary" onPress={() => window.location.assign("/sign-up")}>
          {t("console.signup.startAgain")}
        </Button>
      </Card>
    );
  return (
    <Card className="flex items-center gap-3 p-5" role="status">
      <Spinner aria-hidden size="sm" />
      <span>{t("console.signup.verify.verifying")}</span>
    </Card>
  );
}

/** Http: back from Better Auth's verification link (`?verified=1`) — the cookie is set. */
function ReturnedVerified({ onVerified }: { onVerified: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "missing">("checking");
  useEffect(() => {
    let live = true;
    identity
      .session()
      .then((s) => {
        if (!live) return;
        if (s) {
          void navigate("/sign-up", { replace: true });
          onVerified();
        } else setState("missing");
      })
      .catch(() => live && setState("missing"));
    return () => {
      live = false;
    };
  }, [navigate, onVerified]);

  if (state === "checking")
    return (
      <Card className="flex items-center gap-3 p-5" role="status">
        <Spinner aria-hidden size="sm" />
        <span>{t("console.signup.verify.verifying")}</span>
      </Card>
    );
  return (
    <Card className="space-y-4 p-5">
      <p role="alert">{t("console.signup.verify.notSignedIn")}</p>
      <div className="flex flex-wrap gap-2">
        <Button onPress={() => void navigate("/sign-in")}>{t("console.signup.signIn")}</Button>
        <Button variant="secondary" onPress={() => window.location.assign("/sign-up")}>
          {t("console.signup.startAgain")}
        </Button>
      </div>
    </Card>
  );
}

/** Step 4 — then a full page load, so the console session and the new academy load fresh. */
function Done({ name }: { name: string }) {
  const { t } = useI18n();
  useEffect(() => {
    const id = window.setTimeout(() => window.location.assign("/?welcome=1"), 1800);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <Card className="space-y-4 p-6 text-center" role="status">
      <CircleCheck aria-hidden className="mx-auto size-10 text-success" />
      <div className="space-y-1">
        <h1 className="type-h3">{t("console.signup.done.title", { name })}</h1>
        <p className="type-small text-muted">{t("console.signup.done.body")}</p>
      </div>
      <Button fullWidth onPress={() => window.location.assign("/?welcome=1")}>
        {t("console.signup.done.open")}
      </Button>
    </Card>
  );
}

/** `?plan=starter|pro|business|enterprise` — sold through "Book a demo". */
function DemoPlan({ plan }: { plan: AcademyPlanId | null }) {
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
            to="/sign-up?plan=free"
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
