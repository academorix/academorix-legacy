import { ArrowUpRightFromSquare, Smartphone } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { Notice } from "@/components/platform";
import {
  desktopSessionSettled,
  safeNext,
  useConsoleSession,
  type SignInResult,
} from "@/components/console-session/console-session";
import { signInWithSystemBrowser } from "@/functions/desktop-auth.function";
import { useDesktopT, type DesktopKey } from "@/functions/desktop-i18n.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Sign-in inside the desktop app (backlog 3D.4). One action: "Sign in with your browser". The
 * browser signs the person in the normal way (passkey, Google, Apple, an emailed link, the
 * password and its second step) and hands back a one-time code; this window trades it for the
 * app's own session, kept in the OS keychain. Nothing is typed here: no password, no passkey
 * prompt, no provider button, no emailed link, at any step.
 */
export default function DesktopBrowserSignIn() {
  const { t } = useI18n();
  const dt = useDesktopT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const { status, completeDesktopSignIn } = useConsoleSession();
  const [phase, setPhase] = useState<"idle" | "waiting" | "finishing">("idle");
  const [problem, setProblem] = useState<DesktopKey | null>(null);
  const [appOnly, setAppOnly] = useState<string | null>(null);
  const attempt = useRef<AbortController | null>(null);

  // Signed in (just now, or already): into the console.
  useEffect(() => {
    if (status === "ready") void navigate(next, { replace: true });
  }, [status, next, navigate]);

  // Leaving the screen ends the wait; a late callback is then ignored.
  useEffect(() => () => attempt.current?.abort(), []);

  async function start() {
    attempt.current?.abort();
    const mine = new AbortController();
    attempt.current = mine;
    setProblem(null);
    setAppOnly(null);
    setPhase("waiting");
    // A session an earlier sign-out could not end is ended first: signing in over it would
    // replace its token, and its session could then never be ended from this computer.
    if (!(await desktopSessionSettled())) {
      if (attempt.current === mine) {
        attempt.current = null;
        setPhase("idle");
        setProblem("console.desktop.signIn.network");
      }
      return;
    }
    if (attempt.current !== mine) return;
    let refused: Extract<SignInResult, { ok: false }> | null = null;
    const result = await signInWithSystemBrowser(async (input) => {
      setPhase("finishing");
      const out = await completeDesktopSignIn(input);
      if (!out.ok) {
        refused = out;
        throw new Error("refused");
      }
    }, mine.signal);
    // Replaced by a newer attempt, or the screen is gone.
    if (attempt.current !== mine) return;
    attempt.current = null;
    setPhase("idle");
    if (result.ok || result.reason === "cancelled") return;
    const why = refused as Extract<SignInResult, { ok: false }> | null;
    if (why?.reason === "no_console") setAppOnly(why.name);
    else if (why?.reason === "network") setProblem("console.desktop.signIn.network");
    else if (result.reason === "timed_out") setProblem("console.desktop.signIn.timedOut");
    else setProblem("console.desktop.signIn.failed");
  }

  function cancel() {
    attempt.current?.abort();
    attempt.current = null;
    setPhase("idle");
  }

  return (
    <AuthFrame context="signin" docTitle={t("auth.signIn.docTitle")}>
      <div className="space-y-2">
        <h1 className="type-title text-[28px] leading-none italic">{t("auth.signIn.title")}</h1>
        <p className="type-small text-muted">{t("auth.signIn.subtitle")}</p>
      </div>
      <Card className="space-y-4 p-5" data-testid="desktop-sign-in">
        {problem ? (
          <p className="type-small text-danger" data-testid="desktop-sign-in-error" role="alert">
            {dt(problem)}
          </p>
        ) : null}
        {appOnly ? (
          <Notice
            icon={Smartphone}
            kind="info"
            role="alert"
            title={t("auth.signIn.appOnlyTitle", { name: appOnly })}
          >
            {t("auth.signIn.appOnlyBody")}
          </Notice>
        ) : null}
        {phase === "idle" ? (
          <>
            <Button fullWidth data-testid="desktop-sign-in-browser" onPress={() => void start()}>
              {dt("console.desktop.signIn.browser")}
              <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <p className="type-small text-pretty text-muted">{dt("console.desktop.signIn.body")}</p>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3" role="status">
              <Spinner size="sm" />
              <p className="type-small font-semibold">
                {dt(
                  phase === "finishing"
                    ? "console.desktop.signIn.finishing"
                    : "console.desktop.signIn.waiting",
                )}
              </p>
            </div>
            {phase === "waiting" ? (
              <>
                <p className="type-small text-pretty text-muted">
                  {dt("console.desktop.signIn.waitingBody")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onPress={() => void start()}>
                    {dt("console.desktop.signIn.again")}
                  </Button>
                  <Button size="sm" variant="ghost" onPress={cancel}>
                    {dt("console.desktop.signIn.cancel")}
                  </Button>
                </div>
              </>
            ) : null}
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
