import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { safeNext, useConsoleSession } from "@/lib/console-session";
import { readAuthCallback } from "@/lib/desktop/auth-callback";
import { claimCallback } from "@/lib/desktop/browser-sign-in";
import { useI18n } from "@/lib/i18n";

/*
 * /auth/callback (docs/adr/0023): where `academorix://auth/callback?code=…&state=…` lands in the
 * desktop app once the system browser signed the member in. It redeems the one-time code with the
 * PKCE verifier this app kept, and goes to where the member was headed. A link that this app did
 * not start (no attempt, another state, too old) is refused, never redeemed.
 */
export default function DesktopAuthCallback() {
  const { t } = useI18n();
  const { search } = useLocation();
  const navigate = useNavigate();
  const { completeBrowserSignIn } = useConsoleSession();
  const [failure, setFailure] = useState<string | null>(null);
  // StrictMode runs effects twice; an attempt is redeemed once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const link = readAuthCallback(search);
    const claimed = link ? claimCallback(link.code, link.state) : null;
    if (!claimed) {
      setFailure(t("console.desktop.signIn.notOurs"));
      return;
    }
    void completeBrowserSignIn({ code: claimed.code, verifier: claimed.verifier }).then((r) => {
      if (r.ok) void navigate(safeNext(claimed.next), { replace: true });
      else setFailure(t("console.desktop.signIn.failed"));
    });
  }, [search, t, navigate, completeBrowserSignIn]);

  return (
    <AuthFrame context="signin" docTitle={t("console.desktop.authCallback.docTitle")}>
      <Card>
        <Card.Content className="space-y-4">
          {failure ? (
            <>
              <p className="type-small text-danger" role="alert">
                {failure}
              </p>
              <Button
                variant="secondary"
                onPress={() => void navigate("/sign-in", { replace: true })}
              >
                {t("console.desktop.authCallback.back")}
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-3" role="status">
              <Spinner size="sm" />
              <p className="type-small">{t("console.desktop.authCallback.working")}</p>
            </div>
          )}
        </Card.Content>
      </Card>
    </AuthFrame>
  );
}
