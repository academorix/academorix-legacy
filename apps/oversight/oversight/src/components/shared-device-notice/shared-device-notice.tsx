import {
  DISCARD_OTHERS_STEP_UP,
  DeviceVaultError,
  reportPendingEvents,
  stepUpCounts,
  type DeviceAuditEvent,
  type OthersOnDevice,
} from "@academorix/oversight-api/device-vault";
import { useReportDeviceEvent, useSession } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";

import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { openStepUp } from "@/components/step-up/step-up";
import { useI18n } from "@/components/i18n/i18n";
import { useInspectorHost } from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";

/*
 * Another official's unsent items on a shared phone (IN-6, the lead's yes of 19 Nov 2026). The
 * device keeps them sealed under their owner's key: this official cannot open or send them. The
 * notice says how many wait, that only their owner can send them by signing in on this phone, and
 * the day the sweep deletes them (14 days after sealing). "Discard them" deletes them sooner, unread,
 * and only inside a step-up window the server answered (`session.auth`): without one the step-up
 * sheet opens and the person presses again once it is done; nothing is discarded behind their back.
 * The vault is the outbox's own (`useInspectorHost().vault`): one store, sealed, for the queue and this notice.
 * A discard is audited on the server (ACA-862): the vault queues one event (who, the step-up, how many, whose, the
 * day; never an item) and the notice sends it now, after a discard and whenever the connection comes back. A failed
 * send keeps it for the next time.
 */

/** One queued event, sent with its own id as the write's intent key: a resend replays it. */
function sendEvent(
  report: ReturnType<typeof useReportDeviceEvent>["mutateAsync"],
  event: DeviceAuditEvent,
) {
  return report(event, { intentKey: event.clientEventId });
}

export function SharedDeviceNotice({ enabled }: { enabled: boolean }) {
  const { t, format } = useI18n();
  const vault = useInspectorHost()?.vault ?? null;
  const outbox = enabled ? vault : null;
  const session = useSession().data;
  const [asking, setAsking] = useState(false);
  const [needsStepUp, setNeedsStepUp] = useState(false);
  const [discarded, setDiscarded] = useState(0);
  const reportEvent = useReportDeviceEvent().mutateAsync;
  // No key yet (or no WebCrypto): nothing is sealed on this page, so nothing of another official shows.
  const others: OthersOnDevice | null = useMemo(
    () => (outbox ? outbox.others() : null),
    // `discarded` reads the vault again after a discard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [outbox, discarded],
  );

  useEffect(() => {
    if (!outbox) return;
    let busy = false;
    const flush = () => {
      if (busy || navigator.onLine === false) return;
      busy = true;
      void reportPendingEvents(outbox, (event) => sendEvent(reportEvent, event))
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    };
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [outbox, reportEvent]);

  if (!outbox || !others || others.count === 0) return null;

  const close = () => {
    setAsking(false);
    setNeedsStepUp(false);
  };

  const discard = () => {
    if (!stepUpCounts(session?.auth)) {
      setNeedsStepUp(true);
      openStepUp(DISCARD_OTHERS_STEP_UP);
      return;
    }
    try {
      const count = outbox.discardOthers(session?.auth);
      setDiscarded((n) => n + 1);
      // Report the discard at once when online; the effect above retries when the connection is back.
      void reportPendingEvents(outbox, (event) => sendEvent(reportEvent, event)).catch(
        () => undefined,
      );
      close();
      notify.success(t("oversight.inspector.outbox.others.discarded", { count }));
    } catch (error) {
      if (error instanceof DeviceVaultError && error.code === "step_up_required") {
        setNeedsStepUp(true);
        openStepUp(DISCARD_OTHERS_STEP_UP);
        return;
      }
      notify.error(t("oversight.inspector.outbox.others.failed"));
    }
  };

  const deletesOn = others.deletesAt ? format.date(others.deletesAt, "long") : "";

  return (
    <section className="space-y-2" data-testid="shared-device-notice">
      <Notice
        kind="warning"
        role="status"
        title={t("oversight.inspector.outbox.others.title", { count: others.count })}
      >
        <p>{t("oversight.inspector.outbox.others.body", { officials: others.officials })}</p>
        <p>{t("oversight.inspector.outbox.others.deletes", { date: deletesOn })}</p>
      </Notice>
      <Button size="sm" variant="danger-soft" onPress={() => setAsking(true)}>
        {t("oversight.inspector.outbox.others.discard", { count: others.count })}
      </Button>
      <OverlayConfirm
        body={
          <div className="space-y-2">
            <p>{t("oversight.inspector.outbox.others.confirmBody", { count: others.count })}</p>
            {needsStepUp ? (
              <p className="font-semibold">{t("oversight.inspector.outbox.others.stepUp")}</p>
            ) : null}
          </div>
        }
        confirmLabel={t("oversight.inspector.outbox.others.confirm")}
        isOpen={asking}
        title={t("oversight.inspector.outbox.others.confirmTitle", { count: others.count })}
        tone="danger"
        onCancel={close}
        onConfirm={discard}
      />
    </section>
  );
}
