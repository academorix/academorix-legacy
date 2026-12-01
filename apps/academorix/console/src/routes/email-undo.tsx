import { stableErrorCode } from "@academorix/api";
import { useUndoEmailChange } from "@academorix/api/react";
import { ShieldExclamation } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { StatePage } from "@/components/platform/state-page";
import {
  EMAIL_UNDO_PATH,
  emailUndoNextKey,
  emailUndoRefusal,
  emailUndoTokenFrom,
  emailUndoView,
  type EmailUndoPhase,
  type EmailUndoRecovery,
} from "@/functions/email-undo";
import { credentialSearch, dropCredential } from "@/functions/link-credentials";

/*
 * `/email/undo#token=…` (ACA-2977): the "This wasn't me" link of the mail the previous address gets
 * when an account's address is changed. The rules are functions/email-undo.ts; the server
 * (POST /identity/email/undo) decides everything:
 *
 *   ask      what happened and the choice. Nothing is sent until Restore my previous address is
 *            pressed (an outlined danger button, ui.md "Danger actions"); It was me just leaves
 *   done     the previous address is back and every session ended; the line says whether a reset
 *            link was sent to it or the account is recovered through Ops
 *   gone     expired, already used or not a link of ours: the server's one answer
 *   invalid  the link is missing its value: nothing is sent
 *
 * Public route like sign-in (a full page outside the console's gate): the previous mailbox is the
 * proof, no session is needed, and the confirmation stays on screen after every session has ended.
 * The token is held since boot (link-credentials.ts), never in the address, and is sent in the one
 * request (ACA-2952). Any other failure is a toast with the error's own words.
 */
/** The undo-an-address-change page (see the header). */
export default function EmailUndoPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { status, signOut } = useConsoleSession();
  const undo = useUndoEmailChange();
  // ACA-2952: the token was taken out of the fragment at boot and is held for this page.
  const [token] = useState(() => emailUndoTokenFrom(credentialSearch(pathname, search)));
  const [phase, setPhase] = useState<EmailUndoPhase>("idle");
  const [recovery, setRecovery] = useState<EmailUndoRecovery>("reset_link_sent");
  const view = emailUndoView({ token, phase });

  async function restore() {
    if (!token) return;
    try {
      const answer = await undo.mutateAsync({ token });
      dropCredential(EMAIL_UNDO_PATH);
      setRecovery(answer.recovery);
      setPhase("done");
      // The server ended every session, this one too: forget it here, the confirmation stays.
      if (status === "ready") await signOut().catch(() => undefined);
    } catch (e) {
      if (emailUndoRefusal(stableErrorCode(e)) === "gone") {
        dropCredential(EMAIL_UNDO_PATH);
        setPhase("gone");
      } else notify.apiError(e);
    }
  }

  return (
    <AuthFrame context="signin" docTitle={t("auth.emailUndo.docTitle")}>
      {view === "ask" ? (
        <Card className="space-y-4 p-5" data-testid="email-undo" data-view="ask">
          <span className="grid size-10 place-items-center rounded-control bg-warning-soft text-warning-soft-foreground">
            <ShieldExclamation aria-hidden className="size-5" />
          </span>
          <div className="space-y-1">
            <h1 className="type-h3">{t("auth.emailUndo.title")}</h1>
            <p className="type-small text-pretty text-muted">{t("auth.emailUndo.body")}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Button
              fullWidth
              data-testid="email-undo-restore"
              isPending={undo.isPending}
              variant="danger-soft"
              onPress={() => void restore()}
            >
              {t("auth.emailUndo.action")}
            </Button>
            <Button
              fullWidth
              isDisabled={undo.isPending}
              variant="ghost"
              onPress={() => void navigate("/", { replace: true })}
            >
              {t("auth.emailUndo.itWasMe")}
            </Button>
          </div>
        </Card>
      ) : view === "done" ? (
        <StatePage
          illustration="security"
          level={1}
          role="status"
          testId="email-undo-done"
          title={t("auth.emailUndo.done.title")}
          body={`${t("auth.emailUndo.done.body")} ${t(emailUndoNextKey(recovery))}`}
          actions={
            <Button fullWidth onPress={() => void navigate("/sign-in", { replace: true })}>
              {t("auth.emailUndo.done.action")}
            </Button>
          }
        />
      ) : (
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="email-undo-closed"
          title={t(view === "gone" ? "auth.emailUndo.gone.title" : "auth.emailUndo.invalid.title")}
          body={t(view === "gone" ? "auth.emailUndo.gone.body" : "auth.emailUndo.invalid.body")}
          actions={
            <Button fullWidth variant="secondary" onPress={() => void navigate("/forgot-password")}>
              {t("auth.emailUndo.resetPassword")}
            </Button>
          }
        />
      )}
    </AuthFrame>
  );
}
