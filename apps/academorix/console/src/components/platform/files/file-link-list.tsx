import { useFileDownloadUrl } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Paperclip } from "@gravity-ui/icons";

import { useI18n } from "@/components/i18n/i18n";

/**
 * Attached files as "File 1, File 2 …" chips that open a signed URL in a new tab. The files
 * service decides who may read each one; a file still being checked shows greyed.
 */
export function FileLinkList({ fileIds }: { fileIds: readonly string[] }) {
  if (!fileIds.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {fileIds.map((id, n) => (
        <FileLink key={id} id={id as Id<"file">} n={n + 1} />
      ))}
    </div>
  );
}

function FileLink({ id, n }: { id: Id<"file">; n: number }) {
  const { t } = useI18n();
  const url = useFileDownloadUrl(id);
  const cls =
    "inline-flex items-center gap-1 rounded-control border border-separator px-2 py-1 type-caption";
  const label = (
    <>
      <Paperclip aria-hidden className="size-3.5 shrink-0" />
      {t("files.link.numbered", { n })}
    </>
  );
  return url.data ? (
    <a
      aria-label={t("files.link.numberedA11y", { n })}
      className={`${cls} hover:bg-surface-secondary`}
      href={url.data.url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {label}
    </a>
  ) : (
    <span className={`${cls} text-muted`}>{label}</span>
  );
}
