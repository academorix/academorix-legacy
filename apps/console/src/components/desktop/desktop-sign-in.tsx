import { Button, Card } from "@heroui/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { errorSentence, notify } from "@/components/platform/notify";
import { safeNext } from "@/lib/console-session";
import {
  cancelSignIn,
  pendingSignIn,
  startBrowserSignIn,
  subscribePending,
} from "@/lib/desktop/browser-sign-in";
import { verificationCode } from "@/lib/desktop/pkce";
import { CONSOLE_ORIGIN } from "@/lib/desktop/runtime";
import { useI18n } from "@/lib/i18n";
import { CONFIG_ERROR } from "@/lib/config";

/*
 * /sign-in in the desktop app (docs/adr/0021, backlog 3D.4): one button that signs in through the
 * system browser, and — while it waits — the confirmation code the browser page also shows. The
 * rest of the sign-in (password, passkey, two-step, workspace choice) happens on the web page.
 */
export default function DesktopSignIn() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  // The attempt lives in sessionStorage; re-read on its change events, not on a timer.
  const attemptKey = useSyncExternalStore(
    subscribePending,
    () => pendingSignIn()?.challenge ?? "",
    () => "",
  );
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    if (!attemptKey) {
      setCode(null);
      return;
    }
    void verificationCode(attemptKey).then((c) => live && setCode(c));
    return () => {
      live = false;
    };
  }, [attemptKey]);

  const start = async () => {
    if (!CONSOLE_ORIGIN) {
      notify.danger(t("console.desktop.signIn.openFailed"), {
        description: CONFIG_ERROR ?? "VITE_CONSOLE_URL is not set for this build.",
      });
      return;
    }
    setBusy(true);
    try {
      await startBrowserSignIn(CONSOLE_ORIGIN, next);
    } catch (e) {
      notify.danger(t("console.desktop.signIn.openFailed"), { description: errorSentence(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame context="signin" docTitle={t("console.desktop.signIn.docTitle")}>
      <Card>
        <Card.Content className="space-y-4">
          <h1 className="type-h2">{t("console.desktop.signIn.title")}</h1>
          <p className="type-small text-muted">{t("console.desktop.signIn.body")}</p>
          {attemptKey ? (
            <div className="space-y-3" role="status">
              <p className="type-small font-semibold">{t("console.desktop.signIn.waiting")}</p>
              {code ? (
                <div>
                  <p className="type-caption text-muted">{t("console.desktop.signIn.code")}</p>
                  <p className="type-h2 font-mono tabular-nums" dir="ltr" translate="no">
                    {code}
                  </p>
                </div>
              ) : null}
              <p className="type-small text-muted">{t("console.desktop.signIn.codeHint")}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onPress={cancelSignIn}>
                  {t("console.desktop.signIn.cancel")}
                </Button>
                <Button isPending={busy} variant="tertiary" onPress={() => void start()}>
                  {t("console.desktop.signIn.button")}
                </Button>
              </div>
            </div>
          ) : (
            <Button isPending={busy} variant="primary" onPress={() => void start()}>
              {t("console.desktop.signIn.button")}
            </Button>
          )}
        </Card.Content>
      </Card>
    </AuthFrame>
  );
}
