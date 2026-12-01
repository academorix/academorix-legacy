import { useStopMorningBrief } from "@academorix/api/react";
import { BellSlash } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { StatePage } from "@/components/platform/state-page";
import {
  aiBriefStopSignInPath,
  aiBriefStopView,
  briefStopTokenOf,
  forgetAiBriefStop,
  rememberAiBriefStop,
} from "@/functions/ai-brief-stop";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import { credentialSearch } from "@/functions/link-credentials";

/*
 * `/ai/brief/stop?t=…` (ACA-2736; ui.md "The morning brief"): the page every morning brief's
 * opt-out link opens, in the app's inbox and in the email.
 *
 *   signed out   the normal sign-in, then back here (a family member keeps their session for it)
 *   open         one card: what the brief is, the account, and the one button. Nothing changes
 *                until it is pressed (a mail scanner opening the link is harmless).
 *   done         the brief is off (or was already), in the server's fixed words
 *   closed       not this member's brief in this academy: the server's fixed words
 *   invalid      the link is missing its value
 *
 * The page hands the token to the server as it came; it trusts nothing in it.
 */

type Pressed = "stopped" | "already" | "closed";

export default function AiBriefStopPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { status, me, signOut } = useConsoleSession();
  const id = useId();
  // ACA-2952: the token was taken out of the fragment at boot and is held for this page.
  const [token] = useState(() => briefStopTokenOf(credentialSearch(pathname, search)));
  const stop = useStopMorningBrief();
  const [done, setDone] = useState<{ outcome: Pressed; message: string } | null>(null);
  const [failed, setFailed] = useState(false);

  // Signed out: the normal sign-in, which comes back to this exact link.
  useEffect(() => {
    if (status !== "signed_out") return;
    const to = aiBriefStopSignInPath(token);
    if (!to) return;
    rememberAiBriefStop();
    void navigate(to, { replace: true });
  }, [status, token, navigate]);

  const shown = aiBriefStopView({ status, token, pressed: done?.outcome ?? null });

  async function onStop() {
    if (!token) return;
    setFailed(false);
    try {
      const r = await stop.mutateAsync({ t: token, locale });
      forgetAiBriefStop();
      setDone({ outcome: r.outcome, message: r.message });
    } catch {
      setFailed(true);
    }
  }

  async function anotherAccount() {
    rememberAiBriefStop();
    await signOut().catch(() => undefined);
  }

  return (
    <AuthFrame context="signin" docTitle={t("auth.aiBriefStop.docTitle")}>
      {shown === "loading" || shown === "sign_in" ? (
        <Card className="p-5" data-testid="ai-brief-stop" data-view={shown}>
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <p className="type-small" role="status">
              {t("console.state.loading")}
            </p>
          </div>
        </Card>
      ) : shown === "invalid" || shown === "closed" ? (
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="ai-brief-stop-closed"
          title={t("auth.aiApprove.closed.title")}
          body={done?.message ?? t("auth.aiBriefStop.closed.body")}
        />
      ) : shown === "done" ? (
        <StatePage
          illustration="security"
          level={1}
          role="status"
          testId="ai-brief-stop-done"
          title={
            done?.outcome === "already"
              ? t("auth.aiBriefStop.done.already")
              : t("auth.aiBriefStop.done.stopped")
          }
          body={`${done?.message ?? ""} ${t("auth.aiApprove.done.close")}`.trim()}
        />
      ) : (
        <Card className="space-y-5 p-5" data-testid="ai-brief-stop" data-view="open">
          <section aria-labelledby={`${id}-title`} className="space-y-3">
            <div className="flex items-start gap-3">
              <BellSlash aria-hidden className="mt-1 size-5 shrink-0 text-mark" />
              <div className="min-w-0 space-y-1">
                <p className="type-label m-0 text-muted">{t("auth.aiBriefStop.label")}</p>
                <h1 className="type-h3 m-0 text-pretty" id={`${id}-title`}>
                  {t("auth.aiBriefStop.title")}
                </h1>
                <p className="type-small m-0 text-muted text-pretty">
                  {t("auth.aiBriefStop.lead")}
                </p>
              </div>
            </div>
          </section>

          <dl className="space-y-1">
            <dt className="type-caption text-muted">{t("auth.aiApprove.account")}</dt>
            <dd className="type-small m-0 font-semibold">
              {`${me?.user.firstName ?? ""} ${me?.user.lastName ?? ""}`.trim()}
            </dd>
          </dl>

          {failed ? (
            <div className="flex flex-col gap-2" role="alert">
              <p className="type-small m-0 text-danger">{t("auth.aiApprove.error.failed")}</p>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              data-testid="ai-brief-stop-press"
              isPending={stop.isPending}
              variant="primary"
              onPress={() => void onStop()}
            >
              {failed ? t("auth.aiApprove.tryAgain") : t("auth.aiBriefStop.stop")}
            </Button>
          </div>
          <Button
            fullWidth
            isDisabled={stop.isPending}
            variant="ghost"
            onPress={() => void anotherAccount()}
          >
            {t("auth.aiApprove.anotherAccount")}
          </Button>
        </Card>
      )}
    </AuthFrame>
  );
}
