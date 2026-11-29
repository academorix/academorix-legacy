import { parsePickupQr } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { useT } from "@/components/i18n/i18n";

// shortcut: BarcodeDetector is Chromium-only (not Firefox/Safari); the typed field and a HID
// scanner (types the payload, normalised by the parser) cover those. Upgrade: a WASM decoder.
type Detector = { detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

/**
 * "Scan with camera": reads QR codes from the webcam until `parse` accepts one, hands the parsed
 * value up and closes. `mismatch` is said when a code is seen that `parse` rejects.
 */
export function CameraScan<T>({
  parse,
  onMatch,
  mismatch,
}: {
  parse: (raw: string) => T | null;
  onMatch: (value: T) => void;
  mismatch: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const Ctor = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;

  useEffect(() => {
    if (!open || !Ctor) return;
    let stop = false;
    let stream: MediaStream | undefined;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new Ctor({ formats: ["qr_code"] });
        // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- `stop` is set by the effect's cleanup while the loop awaits
        while (!stop) {
          const hits = await detector.detect(video.current).catch(() => []);
          const value = hits.map((h) => parse(h.rawValue)).find((v) => v !== null);
          if (value !== undefined && value !== null) {
            onMatch(value);
            setOpen(false);
            return;
          }
          if (hits.length) setHint(mismatch);
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setHint(t("console.rest.reception.scanUnavailable"));
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [open, Ctor, parse, onMatch, mismatch, t]);

  if (!Ctor) return null;
  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant="tertiary"
        onPress={() => {
          setHint(null);
          setOpen((o) => !o);
        }}
      >
        {open ? t("console.rest.reception.scanStop") : t("console.rest.reception.scan")}
      </Button>
      {open ? (
        <>
          <video
            ref={video}
            muted
            playsInline
            aria-label={t("console.rest.reception.scanA11y")}
            className="aspect-video w-full rounded-surface bg-black object-cover"
          />
          {hint ? (
            <p className="type-small text-muted" role="status">
              {hint}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Reads a pickup QR from the webcam and hands the 6-digit code up. */
export function PickupCameraScan({ onCode }: { onCode: (code: string) => void }) {
  const t = useT();
  return (
    <CameraScan
      mismatch={t("console.rest.reception.scanNotPickup")}
      parse={parsePickupQr}
      onMatch={onCode}
    />
  );
}
