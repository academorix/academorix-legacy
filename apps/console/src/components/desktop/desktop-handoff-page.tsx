import { Button, Card } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { errorSentence } from "@/components/platform/notify";
import { useConsoleSession } from "@/lib/console-session";
import { handBackToApp } from "@/lib/desktop/browser-sign-in";
import { readHandoffRequest, verificationCode } from "@/lib/desktop/pkce";
import { useI18n } from "@/lib/i18n";

/*
 * /desktop/sign-in (the WEB console, docs/adr/0021): where the desktop app's system-browser
 * sign-in lands. The member signs in as always; this page then names the account, shows the
 * confirmation code the app shows too, and — only on a press — hands a one-time code back to the
 * app over `academorix://auth/callback`. It never hands off by itself: a link someone else crafted
 * (their challenge, your session) is stopped by you comparing the two codes.
 */
export default function DesktopHandoffPage() {
  const { t } = useI18n();
  const { search, pathname } = useLocation();
  const navigate = useNavigate();
  const { status, me } = useConsoleSession();
  const request = readHandoffRequest(search);
  const [code, setCode] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "opened" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "signed_out" && request)
      void navigate(`/sign-in?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [status, request, pathname, search, navigate]);

  useEffect(() => {
    let live = true;
    if (request) void verificationCode(request.challenge).then((c) => live && setCode(c));
    return () => {
      live = false;
    };
  }, [request?.challenge]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = !request ? (
    <p className="type-small text-danger" role="alert">
      {t("console.desktop.handoff.invalid")}
    </p>
  ) : status !== "ready" ? null : (
    <>
      <p className="type-small text-muted">
        {t("console.desktop.handoff.body", { name: me?.user.firstName ?? "" })}
      </p>
      <div>
        <p className="type-caption text-muted">{t("console.desktop.handoff.code")}</p>
        <p className="type-h2 font-mono tabular-nums" dir="ltr" translate="no">
          {code ?? "…"}
        </p>
      </div>
      <p className="type-small text-muted">{t("console.desktop.handoff.codeHint")}</p>
      {state === "opened" ? (
        <p className="type-small font-semibold" role="status">
          {t("console.desktop.handoff.opened")}
        </p>
      ) : (
        <Button
          isDisabled={!code}
          isPending={state === "busy"}
          variant="primary"
          onPress={() => {
            setState("busy");
            setError(null);
            handBackToApp(request.challenge, request.state).then(
              () => setState("opened"),
              (e: unknown) => {
                setState("failed");
                setError(errorSentence(e));
              },
            );
          }}
        >
          {t("console.desktop.handoff.continue")}
        </Button>
      )}
      {state === "failed" ? (
        <p className="type-small text-danger" role="alert">
          {t("console.desktop.handoff.failed")} {error}
        </p>
      ) : null}
    </>
  );

  return (
    <AuthFrame context="signin" docTitle={t("console.desktop.handoff.docTitle")}>
      <Card>
        <Card.Content className="space-y-4">
          <h1 className="type-h2">{t("console.desktop.handoff.title")}</h1>
          {body}
        </Card.Content>
      </Card>
    </AuthFrame>
  );
}
