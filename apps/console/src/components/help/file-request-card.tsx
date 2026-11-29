import type { FileRef, SupportFileRequest } from "@academorix/api";
import { useSendRequestedFile } from "@academorix/api/react";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ToneChip } from "@/components/dashboard/tone-chip";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

import { SupportFiles } from "./support-files";

/*
 * A file support asked for inside a request (ACA-949), under the operator's message that asks
 * for it. Open: the member uploads it here into a private `support_file` slot (a single-use
 * signed upload URL, scanned; never a public link) and sends it; only support opens it, through
 * this request. Sent: when, and the file (its uploader can open it once the scan says clean).
 * Whether it may be sent is the server's answer (a closed request shows no upload).
 */
export function FileRequestCard({
  ticketId,
  request,
  canSend,
}: {
  ticketId: string;
  request: SupportFileRequest;
  /** The ticket takes replies (the server's `can.reply`). */
  canSend: boolean;
}) {
  const { t, format } = useI18n();
  const send = useSendRequestedFile();
  const [file, setFile] = useState<FileRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = request.status === "open";

  return (
    <div
      className="mt-2 space-y-3 rounded-control border border-separator bg-surface p-3"
      data-testid="support-file-request"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="type-small font-semibold">{t("console.support.fileRequest.title")}</span>
        <ToneChip
          icon={open ? Clock : CircleCheck}
          label={
            open ? t("console.support.fileRequest.waiting") : t("console.support.fileRequest.done")
          }
          tone={open ? "warning" : "success"}
        />
      </div>
      {open && canSend ? (
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!file || busy) return;
            setError(null);
            send.mutate(
              { id: ticketId, requestId: request.id, fileId: file.id },
              {
                onSuccess: () => {
                  setFile(null);
                  notify.success(t("console.support.fileRequest.sent"));
                },
                onError: (err) => setError(notify.apiError(err)),
              },
            );
          }}
        >
          <FileDropzone
            label={t("console.support.fileRequest.label")}
            purpose="support_file"
            value={file}
            onBusyChange={setBusy}
            onChange={setFile}
          />
          <p className="type-caption text-muted">{t("console.support.fileRequest.private")}</p>
          {error ? (
            <p className="type-small text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <Button
            className="min-h-11 sm:min-h-9"
            isDisabled={!file || busy}
            isPending={send.isPending}
            type="submit"
          >
            {t("console.support.fileRequest.send")}
          </Button>
        </form>
      ) : null}
      {!open && request.sentAt ? (
        <div>
          <p className="type-small text-muted">
            {t("console.support.fileRequest.sentOn", { time: format.dateTime(request.sentAt) })}
          </p>
          {request.fileId ? <SupportFiles fileIds={[request.fileId]} /> : null}
        </div>
      ) : null}
    </div>
  );
}
