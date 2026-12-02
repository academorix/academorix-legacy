import type { RecordQrToken } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  useIssueRecordQr,
  useRecordQrTokens,
  useRecordRef,
  useRevokeRecordQr,
} from "@academorix/api/react";
import { Copy, Ellipsis, Link as LinkIcon, QrCode } from "@gravity-ui/icons";
import { AlertDialog, Button, Description, Dropdown, Label, Modal, Skeleton } from "@heroui/react";
import { useEffect, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { notify } from "../notify";
import { recordLink } from "./record-links";

/*
 * <DisplayId publicId /> — a record's human id (ATH-000123) with Copy ID, everywhere a record
 * is shown (spec 056 §16). The menu copies the shareable link (/r/ATH-000123, resolved when
 * opened) and opens the record's QR code: an opaque, revocable token, never the id itself.
 * Renders nothing when the caller can't read display ids.
 */

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify.success(done);
  } catch (e) {
    notify.apiError(e);
  }
}

export function DisplayId({
  publicId,
  className,
  inRow,
}: {
  publicId: string;
  className?: string;
  /**
   * In a list row (board "Rows"): the id is one line, and Copy and More show while the row is
   * hovered or has the focus (always on a touch screen), so the cell stays as high as its row.
   * The list puts the `.row-quick` reveal rules on its body.
   */
  inRow?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRecordRef(publicId);
  const [qrOpen, setQrOpen] = useState(false);
  if (ref.isPending) return <Skeleton className="h-6 w-24" />;
  if (!ref.data) return null;
  const id = ref.data.displayId;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${className ?? ""}`}>
      <span
        className="rounded-surface border border-separator px-1.5 py-0.5 font-mono type-data whitespace-nowrap tabular-nums"
        dir="ltr"
        translate="no"
      >
        {id}
      </span>
      <span
        className={
          inRow
            ? "row-quick inline-flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 [@media(pointer:coarse)]:opacity-100"
            : "contents"
        }
      >
        <Button
          isIconOnly
          aria-label={t("console.records.copyIdOf", { id })}
          size="sm"
          variant="ghost"
          onPress={() => void copy(id, t("console.records.copied", { id }))}
        >
          <Copy aria-hidden className="size-3.5" />
        </Button>
        <Dropdown>
          <Button
            isIconOnly
            aria-label={t("console.records.moreOf", { id })}
            size="sm"
            variant="ghost"
          >
            <Ellipsis aria-hidden className="size-3.5" />
          </Button>
          <Dropdown.Popover placement="bottom end">
            <Dropdown.Menu
              aria-label={t("console.records.moreOf", { id })}
              onAction={(key) => {
                if (key === "link")
                  void copy(recordLink(id), t("console.records.linkCopied", { id }));
                if (key === "qr") setQrOpen(true);
              }}
            >
              <Dropdown.Item id="link" textValue={t("console.records.copyLink")}>
                <LinkIcon aria-hidden className="size-4" />
                <Label>{t("console.records.copyLink")}</Label>
              </Dropdown.Item>
              <Dropdown.Item id="qr" textValue={t("console.records.qr.open")}>
                <QrCode aria-hidden className="size-4" />
                <Label>{t("console.records.qr.open")}</Label>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      </span>
      <QrDialog displayId={id} isOpen={qrOpen} publicId={publicId} onOpenChange={setQrOpen} />
    </span>
  );
}

function QrDialog({
  publicId,
  displayId,
  isOpen,
  onOpenChange,
}: {
  publicId: string;
  displayId: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const tokens = useRecordQrTokens(isOpen ? publicId : null);
  const issue = useIssueRecordQr();
  const current = tokens.data?.[0] ?? null;
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger aria-label={t("console.records.qr.close")} />
          <Modal.Header>
            <Modal.Heading>{t("console.records.qr.title", { id: displayId })}</Modal.Heading>
            <Description>{t("console.records.qr.description")}</Description>
          </Modal.Header>
          <Modal.Body className="space-y-3">
            {tokens.isPending ? (
              <Skeleton className="mx-auto size-48" />
            ) : tokens.isError ? (
              <p className="type-small text-muted" role="alert">
                {isApiError(tokens.error) && tokens.error.code === "permission_denied"
                  ? t("console.records.qr.denied")
                  : t("console.records.qr.failed")}
              </p>
            ) : current ? (
              <QrImage displayId={displayId} token={current} />
            ) : (
              <p className="type-small text-muted">{t("console.records.qr.none")}</p>
            )}
          </Modal.Body>
          <Modal.Footer>
            {tokens.data && !current ? (
              <Button
                isPending={issue.isPending}
                onPress={() => issue.mutate({ publicId }, { onError: (e) => notify.apiError(e) })}
              >
                {t("console.records.qr.create")}
              </Button>
            ) : null}
            {current ? <RevokeQr token={current} /> : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function QrImage({ token, displayId }: { token: RecordQrToken; displayId: string }) {
  const { t, format } = useI18n();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // qrcode loads on first use (owner decision 2026-10-18: keep it out of the first load).
    void import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(`${window.location.origin}/r/${token.token}`, { margin: 1, width: 192 }),
      )
      .then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [token.token]);
  return (
    <figure className="space-y-2 text-center">
      {src ? (
        <img
          alt={t("console.records.qr.alt", { id: displayId })}
          className="mx-auto size-48 rounded-surface bg-white p-2"
          src={src}
        />
      ) : (
        <Skeleton className="mx-auto size-48" />
      )}
      <figcaption className="type-small text-muted">
        {t("console.records.qr.issued", {
          name: token.createdByName,
          when: format.dateTime(token.createdAt),
        })}
      </figcaption>
      {src ? (
        <a
          className="type-small font-medium text-mark underline-offset-2 hover:underline"
          download={`${displayId}-qr.png`}
          href={src}
        >
          {t("console.records.qr.download")}
        </a>
      ) : null}
    </figure>
  );
}

function RevokeQr({ token }: { token: RecordQrToken }) {
  const { t } = useI18n();
  const revoke = useRevokeRecordQr();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger-soft" onPress={() => setOpen(true)}>
        {t("console.records.qr.revoke")}
      </Button>
      <AlertDialog.Backdrop isOpen={open} onOpenChange={setOpen}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[420px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>{t("console.records.qr.revokeTitle")}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="type-small text-muted">{t("console.records.qr.revokeBody")}</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                {t("console.records.cancel")}
              </Button>
              <Button
                isPending={revoke.isPending}
                variant="danger"
                onPress={() =>
                  revoke.mutate(
                    { id: token.id },
                    {
                      onSuccess: () => {
                        setOpen(false);
                        notify.success(t("console.records.qr.revoked"));
                      },
                      onError: (e) => notify.apiError(e),
                    },
                  )
                }
              >
                {t("console.records.qr.revoke")}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
}
