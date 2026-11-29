import { useHeldInviteCount, useSendHeldFamilyInvites } from "@academorix/api/react";
import { Envelope } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

/*
 * Held family invites (backlog V6): while the academy is not live every family invite is held;
 * going live sends them. This card says how many wait and offers "Send invites now". The server
 * answers the count, whether the caller may send and whether the academy is live; nothing here
 * recomputes it. Nothing shows when no invite waits or the caller can't send. One call sends up
 * to 100, so it repeats while the server reports more.
 */
export function HeldInvitesCard({ className }: { className?: string }) {
  const t = useT();
  const count = useHeldInviteCount();
  const send = useSendHeldFamilyInvites();
  const c = count.data;
  if (!c || !c.canSend || c.held === 0) return null;

  const press = async () => {
    let sent = 0;
    try {
      for (let round = 0; round < 50; round++) {
        const r = await send.mutateAsync({});
        sent += r.sent;
        if (r.remaining <= 0 || r.sent === 0) break;
      }
      notify.success(t("console.setup.held.sent", { count: sent }));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <Notice
      actions={
        <Button
          isPending={send.isPending}
          size="sm"
          variant={c.live ? "primary" : "secondary"}
          onPress={() => void press()}
        >
          {t("console.setup.held.send")}
        </Button>
      }
      className={className}
      data-testid="held-invites"
      icon={Envelope}
      kind={c.live ? "warning" : "info"}
      title={t("console.setup.held.title")}
    >
      {c.live
        ? t("console.setup.held.bodyLive", { count: c.held })
        : t("console.setup.held.body", { count: c.held })}
    </Notice>
  );
}
