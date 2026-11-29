import { useFileDownloadUrl } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Paperclip } from "@gravity-ui/icons";

import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { useI18n } from "@/components/i18n/i18n";

/*
 * A ticket message's attachments (platform/files ids). Each shows its scan state in an icon and a
 * word; a file opens only once the scan says clean, so the signed link is never asked for earlier.
 */
export function SupportFiles({ fileIds }: { fileIds: readonly string[] }) {
  const { t } = useI18n();
  if (fileIds.length === 0) return null;
  return (
    <ul aria-label={t("console.support.r180.files")} className="mt-2 space-y-1">
      {fileIds.map((id, n) => (
        <SupportFile key={id} id={id as Id<"file">} n={n + 1} />
      ))}
    </ul>
  );
}

function SupportFile({ id, n }: { id: Id<"file">; n: number }) {
  const { t } = useI18n();
  const scan = useFileScan(id);
  const url = useFileDownloadUrl(scan.canOpen ? id : null);
  const helpKey = fileScanHelpKey(scan.state);
  const name = t("console.support.r180.file", { n });
  return (
    <li className="type-small flex flex-wrap items-center gap-2">
      <Paperclip aria-hidden className="size-3.5 shrink-0" />
      {url.data ? (
        <a
          aria-label={t("console.support.r180.fileOpen", { n })}
          className="underline focus-visible:outline-2 focus-visible:outline-focus"
          href={url.data.url}
          rel="noopener noreferrer"
          target="_blank"
        >
          {name}
        </a>
      ) : (
        <span>{name}</span>
      )}
      <FileScanChip state={scan.state} />
      {helpKey ? <span className="text-muted">{t(helpKey)}</span> : null}
    </li>
  );
}
