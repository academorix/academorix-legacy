import { isApiError } from "@academorix/oversight-api";
import { refreshOversight, useBeginSsoStepUp, useSession } from "@academorix/oversight-api/react";
import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import {
  SSO_STEP_UP_CHANNEL,
  SSO_STEP_UP_RETURN_PATH,
  ssoStepUpOutcomeOf,
} from "@/functions/auth-errors.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * "Confirm it's you to open this record" (board AuthRealmStates F, CTO 28 Nov 2026). In the
 * authority's realm a record that names a person opens only within ten minutes of a confirmation
 * through the authority's own single sign-on; a recent sign-in or an authenticator code is not
 * enough, and the server refuses the read (`sso_reauth_required`) until then: the record is never
 * loaded behind the dialog.
 *
 * "Confirm with your <provider> account" opens the provider's page in a new tab (the new-tab mark,
 * ui.md "Action links"). The tab is opened at the press, before the server answers, so a pop-up
 * blocker lets it through; it loses its way back to this page (`opener`) before it goes anywhere.
 * The provider comes back to `/sso-confirmed` in that tab, which says how it went on a broadcast
 * channel; this dialog then closes, says for how long records open, and asks the refused call again
 * (never replayed behind the person's back: they press again). If the browser blocks the tab, the
 * page itself goes to the provider and comes back here.
 */

type Phase = "ready" | "waiting" | "failed";

export function SsoStepUpSheet({
  provider,
  onClose,
}: {
  /** The connection's label the refusal named, else the authority's short name. */
  provider: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const fmt = useFmt();
  const qc = useQueryClient();
  const session = useSession().data;
  const begin = useBeginSsoStepUp();
  const [phase, setPhase] = useState<Phase>("ready");
  const tab = useRef<Window | null>(null);
  const authority = session?.authority.shortName ?? "";
  const label = provider ?? authority;
  const minutes = Math.max(1, Math.round((session?.auth.lifetimes.stepUpSeconds ?? 600) / 60));
  const lastAt = session?.auth.ssoConfirmedAt ?? null;
  const serverNow = session?.auth.serverNow ?? null;

  // The provider's return, told by the tab it came back to.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(SSO_STEP_UP_CHANNEL);
    const onMessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      const outcome = typeof data === "string" ? ssoStepUpOutcomeOf(data) : null;
      if (!outcome) return;
      if (outcome.outcome === "failed") {
        setPhase("failed");
        return;
      }
      notify.success(t("oversight.auth.ssoStepUp.done", { minutes }));
      void refreshOversight(qc, "all");
      onClose();
    };
    channel.addEventListener("message", onMessage);
    return () => {
      channel.removeEventListener("message", onMessage);
      channel.close();
    };
  }, [minutes, onClose, qc, t]);

  const confirm = () => {
    if (begin.isPending) return;
    // Opened now, at the press: a tab opened after the answer would be blocked.
    const opened = window.open("about:blank", "_blank");
    if (opened) opened.opener = null;
    tab.current = opened;
    setPhase("ready");
    begin.mutate(
      {
        returnHost: window.location.host,
        returnPath: opened
          ? SSO_STEP_UP_RETURN_PATH
          : `${window.location.pathname}${window.location.search}`,
      },
      {
        onSuccess: ({ startUrl }) => {
          if (tab.current) {
            tab.current.location.href = startUrl;
            setPhase("waiting");
          } else window.location.assign(startUrl);
        },
        onError: (error) => {
          tab.current?.close();
          tab.current = null;
          notify.error(
            isApiError(error) && error.message
              ? error.message
              : t("oversight.auth.ssoStepUp.startFailed", { provider: label }),
          );
        },
      },
    );
  };

  return (
    <OverlaySheet
      footer={
        <>
          <OverlayCancel>{t("oversight.auth.ssoStepUp.cancel")}</OverlayCancel>
          <Button
            aria-label={t("oversight.auth.ssoStepUp.confirmLabel", { provider: label })}
            isPending={begin.isPending}
            size="sm"
            variant="primary"
            onPress={confirm}
          >
            {t("oversight.auth.ssoStepUp.confirm", { provider: label })}
            <ArrowUpRightFromSquare aria-hidden className="size-3.5 shrink-0 rtl:-scale-x-100" />
          </Button>
        </>
      }
      heading={
        <span className="flex items-start gap-3">
          {session ? <AuthorityMark authority={session.authority} size="md" /> : null}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="wrap-break-word">{t("oversight.auth.ssoStepUp.title")}</span>
            <span className="type-small font-normal text-muted">
              {t("oversight.auth.ssoStepUp.subtitle")}
            </span>
          </span>
        </span>
      }
      title={t("oversight.auth.ssoStepUp.title")}
      width="narrow"
      onClose={onClose}
    >
      <div className="space-y-4" data-testid="sso-step-up">
        <p className="text-muted">{t("oversight.auth.ssoStepUp.body", { authority, minutes })}</p>
        <Notice
          kind="info"
          title={
            lastAt && serverNow
              ? t("oversight.auth.ssoStepUp.last", { ago: fmt.ago(lastAt, serverNow), authority })
              : t("oversight.auth.ssoStepUp.never", { authority })
          }
        />
        {phase === "waiting" ? (
          <Notice
            kind="info"
            role="status"
            title={t("oversight.auth.ssoStepUp.waiting", { provider: label })}
          />
        ) : null}
        {phase === "failed" ? (
          <Notice
            kind="warning"
            role="alert"
            title={t("oversight.auth.ssoStepUp.failed", { provider: label })}
          />
        ) : null}
      </div>
    </OverlaySheet>
  );
}
