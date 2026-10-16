import { useRecordRef } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import QRCode from "qrcode";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { BadgePrint } from "@/components/platform/print-docs";
import { usePrintDocument } from "@/components/platform/print-document";
import { useT } from "@/lib/i18n";

/**
 * Print an athlete's badge (docs/adr/0023, backlog 3D.8): name, team line, display id and a QR of
 * the display id — what the front-desk kiosk's scanner reads (`/front-desk/kiosk`). The id comes
 * from the record's display id (`useRecordRef`, readable only by roles that may see ids); the QR is
 * drawn here, on the device, and nothing is stored or uploaded.
 */
export function useBadgePrint(athlete: { id: string; name: string; detail: string }): {
  /** False while the display id is loading, or for a role that can't read it. */
  available: boolean;
  start(): void;
  /** Mount once, anywhere (it renders into <body>). */
  node: ReactNode;
} {
  const t = useT();
  const { tenant } = useTenant();
  const ref = useRecordRef(athlete.id);
  const displayId = ref.data?.displayId ?? null;
  const doc = usePrintDocument();
  const [wanted, setWanted] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (!wanted || !displayId || qr) return;
    let live = true;
    void QRCode.toDataURL(displayId, { margin: 1, width: 240 }).then((url) => live && setQr(url));
    return () => {
      live = false;
    };
  }, [wanted, displayId, qr]);

  // The badge is in the DOM once `qr` is set: print on the next frame, then reset.
  useEffect(() => {
    if (!wanted || !qr) return;
    const frame = requestAnimationFrame(() => {
      doc.print();
      setWanted(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted, qr, doc]);

  const start = useCallback(() => setWanted(true), []);
  return {
    available: displayId !== null,
    start,
    node:
      displayId && qr
        ? doc.render(
            <BadgePrint
              academy={tenant?.name ?? ""}
              detail={athlete.detail}
              displayId={displayId}
              name={athlete.name}
              qr={qr}
              qrAlt={t("console.print.badgeQr", { id: displayId })}
            />,
          )
        : null,
  };
}
