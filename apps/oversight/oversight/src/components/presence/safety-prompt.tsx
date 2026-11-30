import type { HelpRequest } from "@academorix/oversight-api";
import { useIntentKey, useRequestHelp } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useWayFail } from "@/components/presence/way-parts";
import { SwitchRow } from "@/components/settings/switch-row";
import { Notice } from "@/components/notice/notice";
import { HELP_PLACE_WAIT_MS, readPlaceWithin } from "@/functions/device-place.function";
import { useI18n } from "@/components/i18n/i18n";
import { useSessionContext } from "@/functions/session.function";

/*
 * "Are you safe?" (PRESENCE-AND-PROOF.md section 4): shown before any way through that leaves the visit, and the
 * whole of the "not safe" way. The authority's own emergency numbers come first (from its profile, never typed
 * here); "I need help now" tells the supervisor and, when the person agrees, shares where the phone is at that
 * moment, once (`requestHelp`). "I am safe" lets the form behind it go on. Leaving a dangerous place is always
 * the first answer: the words say so before anything is asked.
 */

export function SafetyPrompt({
  inspectionId,
  gate,
  onSafe,
  onHelped,
}: {
  inspectionId: string;
  /** The prompt guards a form: "I am safe" lets it open. Without it only "I need help now" is offered. */
  gate: boolean;
  onSafe?: () => void;
  onHelped: (help: HelpRequest) => void;
}) {
  const { t, text } = useI18n();
  const session = useSessionContext();
  const help = useRequestHelp();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const numbers = session.profile.emergencyNumbers;

  const send = () => {
    if (busy) return;
    setBusy(true);
    void (async () => {
      try {
        // The place is read once, now, and only when the person agreed to share it; the call for help never
        // waits long for it (a slow reading is dropped, the help goes without a place).
        const reading = share ? await readPlaceWithin(HELP_PLACE_WAIT_MS) : null;
        const made = await help.mutateAsync(
          {
            inspectionId,
            ...(reading?.kind === "place" ? { place: reading.place } : {}),
          },
          { intentKey: intent },
        );
        intent.renew();
        onHelped(made);
      } catch (error) {
        fail(error);
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <div className="space-y-4" data-testid="safety-prompt">
      <Notice kind="warning" role="note" title={t("oversight.presence.safety.title")}>
        {t("oversight.presence.safety.leave")}
      </Notice>
      {numbers.length > 0 ? (
        <section aria-labelledby="safety-numbers" className="space-y-1.5">
          <h3 className="text-sm font-semibold" id="safety-numbers">
            {t("oversight.presence.safety.numbers")}
          </h3>
          <ul className="space-y-1 text-sm">
            {numbers.map((n) => (
              <li key={n.number} className="flex flex-wrap items-baseline gap-x-2">
                <bdi className="font-mono font-semibold" dir="ltr">
                  {n.number}
                </bdi>
                <span className="text-muted">{text(n.label)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <SwitchRow
        hint={t("oversight.presence.safety.shareHint")}
        isSelected={share}
        label={t("oversight.presence.safety.share")}
        onChange={setShare}
      />
      <div className="flex flex-wrap justify-end gap-2">
        {gate ? (
          <Button size="sm" variant="primary" onPress={onSafe}>
            {t("oversight.presence.safety.safe")}
          </Button>
        ) : null}
        <Button isPending={busy} size="sm" variant={gate ? "danger-soft" : "danger"} onPress={send}>
          {t("oversight.presence.safety.help")}
        </Button>
      </div>
    </div>
  );
}
