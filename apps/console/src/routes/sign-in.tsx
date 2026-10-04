import type { DemoAccount } from "@academorix/api";
import { useApi, useDemoAccounts } from "@academorix/api/react";
import { isIdentityError, routeLookup, validateTenantSwitch } from "@academorix/identity";
import { ArrowLeft, ArrowRight, Envelope, Fingerprint, Smartphone } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, Label, Link, TextField } from "@heroui/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { PoweredBy } from "@/components/appearance/powered-by";
import { Wordmark } from "@/components/dashboard/wordmark";
import { PasswordField } from "@/components/password-field";
import { ROLE_LABEL } from "@/components/dashboard/workspace/labels";
import { WorkspaceLogo, WorkspacePicker } from "@/components/dashboard/workspace/workspace-picker";
import { safeNext, useConsoleSession, type ConsoleSignIn } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import { lookupWorkspaces, markWorkspaceActive, type Workspace } from "@/lib/workspace-directory";
import { currentWorkspaceHint } from "@/lib/workspace-host";

/*
 * Workspace-style sign-in (identifier first):
 *   1. email      → look up the academies the account belongs to
 *   2. workspace  → pick one (skipped with exactly one, or when the subdomain /
 *                   `?workspace=` hint names one you belong to)
 *   3. method     → password · passkey · magic link
 *   4. session    → the active tenant comes from the SESSION after a membership check,
 *                   never from the host.
 *
 * Every step goes through `@academorix/identity` (`lookup` → `routeLookup` → `signIn*`, Better
 * Auth). The live lookup never discloses an account's academies (no enumeration): it answers no
 * workspaces, so the method step runs without one and the academy comes from the session's
 * memberships after sign-in (`me`). The magic link is emailed and signs this browser in when
 * opened (it returns to this page).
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
  | ({ kind: "magic-sent" } & Chosen)
  | { kind: "find" };

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <title>Sign in · Academorix Console</title>
      <main
        className="relative isolate grid min-h-dvh place-items-center bg-background px-4 py-10"
        id="main"
      >
        {/* Brand programme field behind the sign-in and academy finder (low contrast, decorative). */}
        <div
          aria-hidden
          className="brand-pattern-programme-field brand-pattern-sides pointer-events-none absolute inset-0 -z-10 opacity-70"
        />
        <div className="w-full max-w-md space-y-6">
          <div className="flex flex-col items-start gap-4">
            <Wordmark className="h-7 text-[28px]" />
            <div>
              <h1 className="type-title text-[28px] leading-none italic">Academy console</h1>
              <p className="type-small mt-2 text-muted">
                For owners and academy staff. Coaches, families and athletes use the mobile app.
              </p>
            </div>
          </div>
          {children}
          {/* Spec 043, 4.1 — INTEGRATION(044): the redesigned auth frame keeps this mark. */}
          <PoweredBy signedOut />
        </div>
      </main>
    </>
  );
}

export default function SignInPage() {
  const api = useApi();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const { status, signIn } = useConsoleSession();
  const { t } = useI18n();
  const demo = useDemoAccounts();

  const hint = currentWorkspaceHint();

  const [step, setStep] = useState<Step>({ kind: "identify" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appOnly, setAppOnly] = useState<string | null>(null);

  // Already signed in (and not mid-flow): go straight in.
  useEffect(() => {
    if (status === "ready" && step.kind === "identify") void navigate(next, { replace: true });
  }, [status, step.kind, next, navigate]);

  async function identify(address: string) {
    setBusy("identify");
    setError(null);
    setAppOnly(null);
    try {
      const result = await lookupWorkspaces(address);
      const workspaces = result.workspaces;
      const route = routeLookup(result, { surface: "console", hint });
      if (route.next === "app_only" && route.firstName) setAppOnly(route.firstName);
      else if (route.next === "not_found" && result.audience === "unknown")
        // The server doesn't disclose academies before sign-in: prove the account first.
        setStep({ kind: "method", email: address, workspace: null, workspaces: [] });
      else if (route.next === "app_only" || route.next === "not_found")
        setError("We couldn't find a console account for that email.");
      else if (route.next === "method")
        setStep({ kind: "method", email: address, workspace: route.workspace, workspaces });
      else setStep({ kind: "workspace", email: address, workspaces });
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  }

  /** Every method ends here: create the session, then check membership of the chosen academy. */
  async function complete(method: ConsoleSignIn["method"], target: Chosen) {
    setBusy(method);
    setError(null);
    const input: ConsoleSignIn =
      method === "password"
        ? { email: target.email, method, password }
        : { email: target.email, method };
    const r = await signIn(input);
    if (!r.ok) {
      setBusy(null);
      setError(r.reason === "no_console" ? `${r.name} uses the mobile app.` : r.message);
      return;
    }
    // The session decides the tenant: it must be the academy that was chosen, if one was.
    const me = await api.me();
    setBusy(null);
    const chosen = target.workspace;
    if (chosen) {
      try {
        validateTenantSwitch(me.memberships, chosen.tenantId);
      } catch (e) {
        if (!isIdentityError(e, "not_a_member")) throw e;
        setError(`You're not a member of ${chosen.name}.`);
        return;
      }
    }
    const active = me.memberships.find((m) => m.tenant.id === me.activeTenantId);
    const slug = chosen?.slug ?? active?.tenant.slug;
    if (slug) markWorkspaceActive(slug);
    void navigate(next, { replace: true });
  }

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
      Back
    </Button>
  );

  if (step.kind === "find")
    return (
      <Shell>
        <FindYourAcademy
          onBack={() => setStep({ kind: "identify" })}
          onFind={(address) => {
            setEmail(address);
            setStep({ kind: "identify" });
            void identify(address);
          }}
        />
      </Shell>
    );

  if (step.kind === "workspace")
    return (
      <Shell>
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="type-h3">Choose an academy</h2>
              <p className="type-small text-muted">{step.email}</p>
            </div>
            {back({ kind: "identify" })}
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
        </Card>
      </Shell>
    );

  if (step.kind === "method" || step.kind === "magic-sent") {
    const w = step.workspace;
    const chosen: Chosen = { email: step.email, workspace: w, workspaces: step.workspaces };
    return (
      <Shell>
        <Card className="space-y-5 p-5">
          <div className="flex items-start justify-between gap-2">
            {w ? (
              <div className="flex min-w-0 items-center gap-3">
                <WorkspaceLogo size={36} workspace={w} />
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{w.name}</h2>
                  <p className="type-small truncate text-muted">
                    {step.email} · {ROLE_LABEL[w.role] ?? w.role}
                  </p>
                </div>
              </div>
            ) : (
              <div className="min-w-0">
                <h2 className="type-h3">Sign in</h2>
                <p className="type-small truncate text-muted">{step.email}</p>
              </div>
            )}
            {back(
              step.workspaces.length > 1
                ? { kind: "workspace", email: step.email, workspaces: step.workspaces }
                : { kind: "identify" },
            )}
          </div>

          {step.kind === "magic-sent" ? (
            <div className="space-y-3" role="status">
              <p className="flex items-start gap-2">
                <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  We sent a sign-in link to <span className="font-semibold">{step.email}</span>. It
                  works once, for 15 minutes.
                </span>
              </p>
              <p className="type-small text-muted">
                Open it on this device to finish signing in. No email? Check spam, or go back and
                send a new one.
              </p>
            </div>
          ) : (
            <>
              <form
                noValidate
                className="space-y-3"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (!password) return setError("Enter your password.");
                  void complete("password", chosen);
                }}
              >
                <PasswordField
                  autoComplete="current-password"
                  errorMessage={!password ? error : null}
                  isInvalid={Boolean(error) && !password}
                  label="Password"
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
                    className="text-sm"
                    href="/forgot-password"
                    routerOptions={{ state: { email: chosen.email } }}
                  >
                    {t("console.passwordReset.forgotLink")}
                  </Link>
                </p>
                <Button fullWidth isPending={busy === "password"} type="submit">
                  Sign in
                </Button>
              </form>
              <div aria-hidden className="flex items-center gap-3 text-muted">
                <span className="h-px flex-1 bg-separator" />
                <span className="type-caption">or</span>
                <span className="h-px flex-1 bg-separator" />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  isPending={busy === "passkey"}
                  variant="secondary"
                  onPress={() => void complete("passkey", chosen)}
                >
                  <Fingerprint aria-hidden className="size-4" />
                  Use a passkey
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    void identity
                      .requestMagicLink({
                        email: chosen.email,
                        callbackURL: `${window.location.origin}/sign-in`,
                      })
                      .then(() => setStep({ kind: "magic-sent", ...chosen }))
                      .catch(() => setError("We couldn't send the link. Try again."));
                  }}
                >
                  <Envelope aria-hidden className="size-4" />
                  Email me a link
                </Button>
              </div>
            </>
          )}
          {error && (password || step.kind === "magic-sent") ? (
            <p className="type-small text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </Card>
      </Shell>
    );
  }

  // --- identify ---
  const consoleAccounts = (demo.data ?? []).filter((a: DemoAccount) => a.consoleRole);
  return (
    <Shell>
      <Card className="p-5">
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) void identify(email.trim());
            else setError("Enter your work email.");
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
            <Label>Work email</Label>
            <Input autoComplete="username email" placeholder="you@academy.com" />
            <FieldError>{error}</FieldError>
          </TextField>
          <Button fullWidth isPending={busy === "identify"} type="submit">
            Continue
          </Button>
        </form>
        <p className="mt-4 text-center">
          <Link className="text-sm" onPress={() => setStep({ kind: "find" })}>
            Find your academy
          </Link>
        </p>

        {appOnly ? (
          <div
            className="mt-4 flex gap-3 rounded-md bg-surface-secondary p-3 text-surface-secondary-foreground"
            role="status"
          >
            <Smartphone aria-hidden className="mt-0.5 size-5 shrink-0" />
            <p className="type-small">
              <span className="font-semibold">
                Hi {appOnly} — this account uses the mobile app.
              </span>{" "}
              The console is for academy staff. Open Academorix on your phone to see your schedule,
              teams and payments.
            </p>
          </div>
        ) : null}
      </Card>

      {consoleAccounts.length === 0 ? null : (
        <section aria-labelledby="demo-accounts" className="space-y-2">
          <h2 className="type-label text-muted" id="demo-accounts">
            Dev seed accounts · local development
          </h2>
          {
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
                            {ROLE_LABEL[a.consoleRole] ?? a.consoleRole}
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
          }
        </section>
      )}
    </Shell>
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
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-h3">Find your academy</h2>
        <Button size="sm" variant="ghost" onPress={onBack}>
          <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          Back
        </Button>
      </div>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
            return setError("Enter a valid email address.");
          onFind(email.trim());
        }}
      >
        <p className="type-small text-muted">
          Forgot your academy&apos;s address? Sign in with your work email — once you&apos;re in,
          the console lists every academy your account belongs to.
        </p>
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
          <Label>Email</Label>
          <Input autoComplete="email" placeholder="you@academy.com" />
          <FieldError>{error}</FieldError>
        </TextField>
        <Button fullWidth type="submit">
          Continue
        </Button>
      </form>
    </Card>
  );
}
