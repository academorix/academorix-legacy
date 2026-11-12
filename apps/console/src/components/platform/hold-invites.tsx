import { useSendHeldFamilyInvites } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { errorSentence, notify } from "./notify";
import { ToolbarToggle } from "./toolbar-toggle";

/*
 * "Hold family invite emails" (backlog J6) for the people imports: while it is on, the guardians'
 * links are created pending and no email goes out. `SendHeldInvitesButton` (shown on the
 * Complete step when it was on) releases them, a hundred per call, until none remain.
 */

export function HoldInvitesOption({
  held,
  onChange,
}: {
  held: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-1 rounded-md border border-separator px-3 py-3">
      <ToolbarToggle isSelected={held} onChange={onChange}>
        {t("console.import.holdInvites.label")}
      </ToolbarToggle>
      <p className="type-small text-muted">{t("console.import.holdInvites.hint")}</p>
    </div>
  );
}

export function SendHeldInvitesButton() {
  const t = useT();
  const { mutateAsync } = useSendHeldFamilyInvites();
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState<number | null>(null);

  const send = async () => {
    setPending(true);
    try {
      let total = 0;
      for (;;) {
        const r = await mutateAsync({});
        total += r.sent;
        if (r.remaining <= 0 || r.sent === 0) break;
      }
      setSent(total);
      notify.success(t("console.import.holdInvites.sent", { count: total }));
    } catch (e) {
      notify.danger(errorSentence(e));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md bg-surface-secondary px-3 py-3">
      <p className="type-small text-muted">{t("console.import.holdInvites.heldNote")}</p>
      <Button
        isDisabled={sent !== null}
        isPending={pending}
        variant="secondary"
        onPress={() => void send()}
      >
        {t("console.import.holdInvites.sendNow")}
      </Button>
    </div>
  );
}
