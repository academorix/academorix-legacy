import { ArrowRight, CircleCheck } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { backend } from "@/lib/api";
import { useConsoleSession } from "@/lib/console-session";
import { authorizeDesktop, forgetAuthorizeRequest, readAuthorizeRequest } from "@/lib/desktop-auth";
import { useI18n } from "@/lib/i18n";

/*
 * `/desktop/authorize` (backlog 3D.4) — the browser half of a desktop sign-in. The Tauri app
 * opened the SYSTEM browser here with a PKCE challenge + state. Signed out, this sends the person
 * through the normal sign-in (any method, passkeys / OAuth / SSO included) and comes back; signed
 * in, it asks the API for a one-time code bound to the challenge and offers the
 * `academorix://auth/callback` deep link back to the app. The code is useless without the verifier
 * that never left the app, and the page never shows or stores a token.
 */

export default function DesktopAuthorizePage() {
  const { t } = useI18n();
  const { search } = useLocation();
  const { status } = useConsoleSession();
  const [request] = useState(() => readAuthorizeRequest(search));
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (status !== "ready" || !request || !backend || started.current) return;
    started.current = true;
    authorizeDesktop(backend.baseURL, request).then(
      (url) => {
        forgetAuthorizeRequest();
        setLink(url);
        // The browser asks before opening the app; the button below is the fallback.
        window.location.assign(url);
      },
      () => setFailed(true),
    );
  }, [status, request]);

  const frame = (body: React.ReactNode) => (
    <AuthFrame context="signin" docTitle={t("auth.desktopAuthorize.docTitle")}>
      <h1 className="type-title text-[28px] leading-none italic">
        {t("auth.desktopAuthorize.title")}
      </h1>
      {body}
    </AuthFrame>
  );

  if (!request)
    return frame(
      <p className="type-small text-danger" role="alert">
        {t("auth.desktopAuthorize.invalid")}
      </p>,
    );

  if (status === "signed_out")
    return <Navigate replace to={`/sign-in?next=${encodeURIComponent("/desktop/authorize")}`} />;

  if (failed)
    return frame(
      <p className="type-small text-danger" role="alert">
        {t("auth.desktopAuthorize.failed")}
      </p>,
    );

  if (!link)
    return frame(
      <Card className="flex items-center gap-3 p-5" data-testid="desktop-authorize-checking">
        <Spinner size="sm" />
        <p className="type-small text-muted" role="status">
          {t("auth.desktopAuthorize.checking")}
        </p>
      </Card>,
    );

  return frame(
    <Card className="space-y-4 p-5" data-testid="desktop-authorize-ready">
      <span className="grid size-10 place-items-center rounded-full bg-success-soft text-success-soft-foreground">
        <CircleCheck aria-hidden className="size-5" />
      </span>
      <p className="type-small text-muted">{t("auth.desktopAuthorize.body")}</p>
      <Button fullWidth onPress={() => window.location.assign(link)}>
        {t("auth.desktopAuthorize.open")}
        <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      <p className="type-small text-muted">{t("auth.desktopAuthorize.opened")}</p>
    </Card>,
  );
}
