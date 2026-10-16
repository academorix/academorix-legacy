import { useRecordRef } from "@academorix/api/react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import { printDocument } from "@/lib/print-job";

/**
 * Print an athlete's badge (backlog 3D.8): name, team line, display id and a QR of the display id,
 * which is what the front-desk check-in station's scanner reads (`/front-desk/kiosk`). The id comes
 * from the record's display id (`useRecordRef`, readable only by roles that may see ids); the QR is
 * drawn here, on the device, and nothing is stored or uploaded. The paper is the shared print host's
 * `athleteBadge` document (`lib/print-job.ts`).
 */
export function useBadgePrint(athlete: { id: string; name: string; detail: string }): {
  /** False while the display id is loading, or for a role that can't read it. */
  available: boolean;
  start(): void;
} {
  const t = useT();
  const ref = useRecordRef(athlete.id);
  const displayId = ref.data?.displayId ?? null;
  const [wanted, setWanted] = useState(false);

  useEffect(() => {
    if (!wanted || !displayId) return;
    let live = true;
    QRCode.toDataURL(displayId, { margin: 1, width: 240 }).then(
      (qrDataUrl) => {
        if (!live) return;
        setWanted(false);
        printDocument({
          kind: "athleteBadge",
          name: athlete.name,
          detail: athlete.detail,
          displayId,
          qrDataUrl,
        });
      },
      () => {
        if (!live) return;
        setWanted(false);
        notify.danger(t("console.print.badgeFailed"));
      },
    );
    return () => {
      live = false;
    };
  }, [wanted, displayId, athlete.name, athlete.detail, t]);

  const start = useCallback(() => setWanted(true), []);
  return { available: displayId !== null, start };
}
