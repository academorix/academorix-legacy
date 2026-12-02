import { useApprovalLink, useApprovalLinkPress } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { formatTime } from "@/components/dashboard/datetime";
import { StatePage } from "@/components/platform/state-page";
import {
  aiApproveSignInPath,
  aiApproveView,
  approvalLinkOf,
  forgetAiApprove,
  rememberAiApprove,
} from "@/functions/ai-approve";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import { credentialSearch } from "@/functions/link-credentials";

/*
 * `/ai/approve?c=…&s=…` (ACA-2724; ui.md "Approving by email link"): the page an email approval link
 * opens. The assistant proposed a change by email; each of the email's three links (Approve, Change,
 * Cancel) opens this page for its one control.
 *
 *   signed out   the normal sign-in, then back here (a family member keeps their session for it)
 *   open         the approval card: the server-built title, lines and amount, until when, the
 *                account, and the link's one button. Nothing changes until it is pressed.
 *   done         what happened, in the server's fixed words; the answer goes on by email
 *   closed       expired, used, edited, another member's, or switched off: the server's fixed words
 *   invalid      the link is missing its values
 *
 * The page hands the link's two values to the server as they came; it trusts nothing in them.
 */

type Pressed = "approved" | "change" | "cancelled" | "refused";

export default function AiApprovePage() {
  const { t, format, locale } = useI18n();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { status, me, signOut } = useConsoleSession();
  const id = useId();
  // ACA-2952: the signature was taken out of the fragment at boot and is held for this page.
  const [link] = useState(() => approvalLinkOf(credentialSearch(pathname, search)));
  const ready = status === "ready" && me !== null;
  const view = useApprovalLink(link ? { ...link, locale } : null, ready);
  const press = useApprovalLinkPress();
  const [done, setDone] = useState<{ outcome: Pressed; message: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // Signed out: the normal sign-in, which comes back to this exact link.
  useEffect(() => {
    if (status !== "signed_out") return;
    const to = aiApproveSignInPath(link);
    if (!to) return;
    rememberAiApprove();
    void navigate(to, { replace: true });
  }, [status, link, navigate]);

  const data = view.data ?? null;
  const shown = aiApproveView({
    status,
    link,
    pending: view.isPending,
    error: view.isError,
    state: data?.state ?? null,
    pressed: done?.outcome ?? null,
  });

  async function onPress() {
    if (!link) return;
    setFailed(null);
    try {
      const r = await press.mutateAsync({ ...link, locale });
      forgetAiApprove();
      setDone({ outcome: r.outcome, message: r.message });
    } catch {
      setFailed(t("auth.aiApprove.error.failed"));
    }
  }

  async function anotherAccount() {
    rememberAiApprove();
    await signOut().catch(() => undefined);
  }

  const action = data?.action ?? "approve";
  const pressLabel =
    action === "approve"
      ? t("console.assistant.approval.approve")
      : action === "change"
        ? t("auth.aiApprove.change")
        : t("auth.aiApprove.cancelRequest");
  const doneTitle =
    done?.outcome === "approved"
      ? t("auth.aiApprove.done.approved")
      : done?.outcome === "change"
        ? t("auth.aiApprove.done.change")
        : t("auth.aiApprove.done.cancelled");
  const p = data?.preview ?? null;

  return (
    <AuthFrame context="signin" docTitle={t("auth.aiApprove.docTitle")}>
      {shown === "loading" || shown === "sign_in" ? (
        <Card className="p-5" data-testid="ai-approve" data-view={shown}>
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
          testId="ai-approve-closed"
          title={t("auth.aiApprove.closed.title")}
          body={done?.message ?? data?.message ?? t("auth.aiApprove.closed.body")}
        />
      ) : shown === "failed" ? (
        <StatePage
          illustration="error"
          level={1}
          role="alert"
          testId="ai-approve-failed"
          title={t("auth.aiApprove.closed.title")}
          body={t("auth.aiApprove.error.failed")}
          actions={
            <Button variant="secondary" onPress={() => void view.refetch()}>
              {t("auth.aiApprove.tryAgain")}
            </Button>
          }
        />
      ) : shown === "done" ? (
        <StatePage
          illustration="security"
          level={1}
          role="status"
          testId="ai-approve-done"
          title={doneTitle}
          body={`${done?.message ?? ""} ${t("auth.aiApprove.done.close")}`.trim()}
        />
      ) : (
        <Card
          className="space-y-5 p-5"
          data-testid="ai-approve"
          data-view="open"
          data-action={action}
        >
          <section
            aria-describedby={`${id}-note`}
            aria-labelledby={`${id}-title`}
            className="space-y-3"
          >
            <div className="flex items-start gap-3">
              <ShieldCheck aria-hidden className="mt-1 size-5 shrink-0 text-mark" />
              <div className="min-w-0 space-y-1">
                <p className="type-label m-0 text-muted">{t("console.assistant.approval.label")}</p>
                <h1 className="type-h3 m-0 text-pretty" dir="auto" id={`${id}-title`}>
                  {p?.title}
                </h1>
                <p className="type-small m-0 text-muted text-pretty">{t("auth.aiApprove.lead")}</p>
              </div>
            </div>
            {p?.lines.length ? (
              <ul className="type-small m-0 flex list-disc flex-col gap-1 ps-5">
                {p.lines.map((l, i) => (
                  <li key={i} dir="auto">
                    {l}
                  </li>
                ))}
              </ul>
            ) : null}
            {p?.amount ? (
              <p className="m-0 flex items-baseline justify-between gap-3">
                <span className="type-small text-muted">
                  {t("console.assistant.approval.amount")}
                </span>
                <span className="type-h3 tabular-nums">{format.money(p.amount)}</span>
              </p>
            ) : null}
            <p className="type-small m-0 text-muted" id={`${id}-note`}>
              {t("console.assistant.approval.note")}{" "}
              {data?.expiresAt
                ? t("console.assistant.approval.expires", { time: formatTime(data.expiresAt) })
                : null}
            </p>
          </section>

          <dl className="space-y-1">
            <dt className="type-caption text-muted">{t("auth.aiApprove.account")}</dt>
            <dd className="type-small m-0 font-semibold">
              {`${me?.user.firstName ?? ""} ${me?.user.lastName ?? ""}`.trim()}
            </dd>
          </dl>

          {failed ? (
            <p className="type-small m-0 text-danger" role="alert">
              {failed}
            </p>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              data-testid="ai-approve-press"
              isPending={press.isPending}
              variant={action === "approve" ? "primary" : "secondary"}
              onPress={() => void onPress()}
            >
              {pressLabel}
            </Button>
          </div>
          <Button
            fullWidth
            isDisabled={press.isPending}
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
