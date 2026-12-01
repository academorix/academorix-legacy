import { stableErrorCode } from "@academorix/api";
import { useEndEverySessionFromNotice } from "@academorix/api/react";
import { CircleCheck, ShieldExclamation, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { ConfirmItsYou } from "@/components/dashboard/security/confirm-its-you";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import {
  wasntMePagePath,
  wasntMeRefusal,
  wasntMeTokenFrom,
  wasntMeView,
  type WasntMePhase,
} from "@/functions/wasnt-me";
import { credentialSearch } from "@/functions/link-credentials";

/*
 * `/security/wasnt-me#token=…` (ACA-2901 f4): the "This wasn't me" link of an email-unlock notice
 * (email and inbox). The rules are lib/wasnt-me.ts; the server (POST /identity/me/wasnt-me)
 * decides everything:
 *
 *   signed out   the normal sign-in, every method, then back here
 *   signed in    what happened, then End every session (an outlined danger button, ui.md "Danger
 *                actions") or It was me. Nothing ends until the button is pressed
 *   check        the server asks for a fresh second factor (`step_up_required`): "Confirm it's
 *                you", the shared second step, then the same request once more
 *   done         every session ended, this one too: Sign in
 *
 * Public route like sign-in (a full page outside the console's gate), so the confirmation stays on
 * screen after this session ends. The token is held since boot, or since the in-app navigation that
 * opened the page (an inbox notice, lib/link-credentials.ts), never in the address, and is sent in the
 * one request (ACA-2952).
 */
/** The "This wasn't me" page (see the header). */
export default function WasntMePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { status, signOut } = useConsoleSession();
  const endAll = useEndEverySessionFromNotice();
  // ACA-2952: the token was taken out of the fragment at boot and is held for this page.
  const [token] = useState(() => wasntMeTokenFrom(credentialSearch(pathname, search)));
  const [phase, setPhase] = useState<WasntMePhase>("idle");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = wasntMeView({ token, status, phase });

  // Signed out: the normal sign-in, which comes back to this exact link.
  useEffect(() => {
    if (view === "sign_in" && token)
      void navigate(`/sign-in?next=${encodeURIComponent(wasntMePagePath(token))}`, {
        replace: true,
      });
  }, [view, token, navigate]);

  /** Send the token; `afterConfirm` is the one retry after "Confirm it's you". */
  async function endEverySession(afterConfirm = false) {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await endAll.mutateAsync({ token });
      setPhase("done");
      // This session ended on the server too: forget it here, the confirmation stays.
      await signOut().catch(() => undefined);
    } catch (e) {
      const refusal = wasntMeRefusal(stableErrorCode(e));
      if (refusal === "confirm" && !afterConfirm) setConfirming(true);
      else if (refusal === "confirm" || refusal === "failed") setError(t("auth.wasntMe.failed"));
      else setPhase(refusal);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame context="signin" docTitle={t("auth.wasntMe.docTitle")}>
      <div className="space-y-2">
        <h1 className="type-title text-[28px] leading-none italic">{t("auth.wasntMe.title")}</h1>
      </div>
      <Card className="space-y-4 p-5" data-testid="wasnt-me" data-view={view}>
        {view === "loading" || view === "sign_in" ? (
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {t("console.state.loading")}
            </p>
          </div>
        ) : view === "done" ? (
          <>
            <span className="grid size-10 place-items-center rounded-control bg-success-soft text-success-soft-foreground">
              <CircleCheck aria-hidden className="size-5" />
            </span>
            <div className="space-y-1" role="status">
              <h2 className="type-h3">{t("auth.wasntMe.done.title")}</h2>
              <p className="type-small text-pretty text-muted">{t("auth.wasntMe.done.body")}</p>
            </div>
            <Button fullWidth onPress={() => void navigate("/sign-in", { replace: true })}>
              {t("auth.wasntMe.done.action")}
            </Button>
          </>
        ) : view === "ask" ? (
          <>
            <span className="grid size-10 place-items-center rounded-control bg-warning-soft text-warning-soft-foreground">
              <ShieldExclamation aria-hidden className="size-5" />
            </span>
            <div className="space-y-1">
              <h2 className="type-h3">{t("auth.wasntMe.notice")}</h2>
              <p className="type-small text-pretty text-muted">{t("auth.wasntMe.body")}</p>
            </div>
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <div className="flex flex-col gap-2">
              <Button
                fullWidth
                data-testid="wasnt-me-end"
                isPending={busy}
                variant="danger-soft"
                onPress={() => void endEverySession()}
              >
                {t("auth.wasntMe.action")}
              </Button>
              <Button
                fullWidth
                isDisabled={busy}
                variant="ghost"
                onPress={() => void navigate("/", { replace: true })}
              >
                {t("auth.wasntMe.itWasMe")}
              </Button>
            </div>
            <ConfirmItsYou
              isOpen={confirming}
              reason={t("auth.wasntMe.action")}
              onConfirmed={() => {
                setConfirming(false);
                return endEverySession(true);
              }}
              onOpenChange={(open) => {
                if (!open) setConfirming(false);
              }}
            />
          </>
        ) : (
          // invalid, used, expired, sign in again: one line and the way on.
          <>
            <span className="grid size-10 place-items-center rounded-control bg-danger-soft text-danger-soft-foreground">
              <TriangleExclamation aria-hidden className="size-5" />
            </span>
            <p className="type-small text-pretty" role="alert">
              {t(
                view === "used"
                  ? "auth.wasntMe.used"
                  : view === "expired"
                    ? "auth.wasntMe.expired"
                    : view === "sign_in_again"
                      ? "auth.wasntMe.signInAgain"
                      : "auth.wasntMe.invalid",
              )}
            </p>
            <Button
              fullWidth
              variant="secondary"
              onPress={() =>
                void (view === "sign_in_again" && token
                  ? signOut()
                      .catch(() => undefined)
                      .then(() => setPhase("idle"))
                  : navigate(status === "ready" ? "/me/security" : "/sign-in", { replace: true }))
              }
            >
              {t(status === "ready" ? "auth.wasntMe.review" : "auth.wasntMe.done.action")}
            </Button>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
