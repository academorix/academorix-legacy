import { useRedeemDayPass, useResolveRecord } from "@academorix/api/react";
import { dayPassQrPayload, type DayPassId } from "@academorix/domain";
import { Printer, QrCode } from "@gravity-ui/icons";
import { Button, Description, InputGroup, Label, Modal, Skeleton, TextField } from "@heroui/react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { recordHref } from "@/components/platform/records/record-links";
import { useT } from "@/lib/i18n";

import { errorText } from "../commerce/kit";
import { PrintStyles } from "../reports/kit";
import { parseDeskScan, type DeskScan } from "./desk-scan-model";
import { CameraScan } from "./pickup-scan";

/**
 * The desk scanner: a day pass QR lets the holder in (the server checks it is valid today); a
 * member card QR or a typed display id opens that record. A HID scanner types into the field and
 * presses Enter; the camera button reads the QR where the browser can.
 */
export function DeskScanner() {
  const t = useT();
  const { act, isPending } = useDeskScanAction();
  const [code, setCode] = useState("");
  const mismatch = t("console.rest.deskScan.unknown");

  const submit = () => {
    const scan = parseDeskScan(code);
    if (!scan) {
      notify.warning(mismatch);
      return;
    }
    setCode("");
    void act(scan);
  };

  return (
    <div className="space-y-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField fullWidth value={code} onChange={setCode}>
          <Label>{t("console.rest.deskScan.label")}</Label>
          <InputGroup fullWidth>
            <InputGroup.Input
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              dir="ltr"
              spellCheck={false}
            />
            <InputGroup.Suffix>
              <Button isPending={isPending} size="sm" type="submit" variant="secondary">
                {t("console.rest.deskScan.go")}
              </Button>
            </InputGroup.Suffix>
          </InputGroup>
          <Description>{t("console.rest.deskScan.help")}</Description>
        </TextField>
      </form>
      <CameraScan mismatch={mismatch} parse={parseDeskScan} onMatch={act} />
    </div>
  );
}

/** What a desk scan does: a day pass is let in (the server checks it); a record opens. Shared with the Desk's search bar. */
export function useDeskScanAction() {
  const t = useT();
  const navigate = useNavigate();
  const redeem = useRedeemDayPass();
  const resolve = useResolveRecord();
  // the stable mutate functions, so the camera loop is not restarted on every render
  const redeemPass = redeem.mutateAsync;
  const openRecord = resolve.mutate;

  const act = useCallback(
    async (scan: DeskScan) => {
      if (scan.kind === "dayPass") {
        try {
          const p = await redeemPass({ passId: scan.id });
          notify.success(t("console.rest.visitors.passUsed"), {
            description: `${p.holderName} · ${p.venueName}`,
          });
        } catch (e) {
          notify.danger(t("console.rest.visitors.passFailed"), { description: errorText(e) });
        }
        return;
      }
      openRecord(scan.input, {
        onSuccess: (r) => void navigate(recordHref(r.type, r.publicId)),
        onError: (e) => notify.apiError(e),
      });
    },
    [redeemPass, openRecord, navigate, t],
  );
  return { act, isPending: redeem.isPending || resolve.isPending };
}

/** A pass's QR for the holder to keep (show on a phone or print); it carries only the pass id. */
export function DayPassQrButton({ id, holderName }: { id: DayPassId; holderName: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void QRCode.toDataURL(dayPassQrPayload(id), { margin: 1, width: 192 }).then(
      (u) => live && setSrc(u),
    );
    return () => {
      live = false;
    };
  }, [open, id]);
  const title = t("console.rest.deskScan.passQrTitle", { name: holderName });
  return (
    <>
      <Button isIconOnly aria-label={title} size="sm" variant="ghost" onPress={() => setOpen(true)}>
        <QrCode aria-hidden className="size-4" />
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.CloseTrigger aria-label={t("console.records.qr.close")} />
            <Modal.Header>
              <Modal.Heading>{title}</Modal.Heading>
              <Description>{t("console.rest.deskScan.passQrDescription")}</Description>
            </Modal.Header>
            <Modal.Body className="report-print space-y-2 text-center">
              <PrintStyles />
              {src ? (
                <img alt={title} className="mx-auto size-48 rounded-lg bg-white p-2" src={src} />
              ) : (
                <Skeleton className="mx-auto size-48 rounded-lg" />
              )}
              <p className="font-medium">{holderName}</p>
            </Modal.Body>
            <Modal.Footer>
              <Button className="print:hidden" variant="secondary" onPress={() => window.print()}>
                <Printer aria-hidden className="size-4" />
                {t("console.rest.till.print")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
