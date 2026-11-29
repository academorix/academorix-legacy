import type { SiteDownloadView } from "@academorix/api";
import { useFileUpload, useRegisterSiteDownload, useSiteDownloads } from "@academorix/api/react";
import {
  SITE_BLOCK_LIMITS,
  isSiteDownloadName,
  type SiteDownloadSection,
} from "@academorix/domain";
import { CircleCheck, Clock, FileText, TriangleExclamation } from "@gravity-ui/icons";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { Button, ProgressBar } from "@heroui/react";
import { useState } from "react";

import { formatDate, formatDateTime } from "@/components/dashboard/datetime";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { LangText, type LangProps } from "./fields";
import { FieldProblem, SavedLine } from "./panel-bits";

/*
 * Download (canvas EditorEmbedBlocks: "A PDF from your files, like a camp timetable"): the
 * link's words, a line under it, and the PDF. A PDF is uploaded through platform/files (purpose
 * `site_download`: PDF only, scanned) and registered with marketing, which gives it the site's
 * key (`dl_…`); the section keeps the key and the name the visitor saves. The site serves it from
 * its own address, only while a published section names it and the scan found it clean. One of
 * the site's earlier PDFs can be chosen again.
 */

/** "winter camp timetable.pdf" from whatever the file was called (a name a visitor may save). */
export function downloadName(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N} ._()-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .slice(0, SITE_BLOCK_LIMITS.fileName - 4)
    .trim();
  const name = `${base || "download"}.pdf`;
  return isSiteDownloadName(name) ? name : "download.pdf";
}

const size = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A PDF's state in words with an icon (never colour alone). */
function FileState({ file }: { file: SiteDownloadView | undefined }) {
  const t = useT();
  if (!file) return null;
  if (file.removed || file.state === "failed")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.website.blocks.download.failed")}
        tone="warning"
      />
    );
  if (file.state === "checking")
    return (
      <StatusChip
        icon={Clock}
        label={t("console.website.blocks.download.checking")}
        tone="default"
      />
    );
  return (
    <StatusChip
      icon={CircleCheck}
      label={t("console.website.blocks.download.ready")}
      tone="success"
    />
  );
}

/** "PDF · 412 KB · added 15 Nov 2026 by Mariam Saleh": what is known of the file, no more. */
function fileLine(file: SiteDownloadView | undefined, t: ReturnType<typeof useT>): string {
  if (!file?.bytes) return "PDF";
  const sizeText = size(file.bytes);
  if (!file.addedAt) return t("console.website.blocks.download.pdfSize", { size: sizeText });
  const date = formatDate(file.addedAt);
  return file.addedByName
    ? t("console.website.blocks.download.fileLine", {
        size: sizeText,
        date,
        name: file.addedByName,
      })
    : t("console.website.blocks.download.fileLineNoName", { size: sizeText, date });
}

export function DownloadFields({
  section: s,
  onChange,
  ...lp
}: LangProps & {
  section: SiteDownloadSection;
  onChange: (next: SiteDownloadSection) => void;
}) {
  const t = useT();
  const list = useSiteDownloads();
  const register = useRegisterSiteDownload();
  const { upload } = useFileUpload({ purpose: "site_download" });
  const [progress, setProgress] = useState<number | null>(null);
  // What was wrong with the last file chosen (board "If something is wrong": name, type and size
  // with the sentence that says why and what to do).
  const [refused, setRefused] = useState<{ name: string; detail: string; why: string } | null>(
    null,
  );
  const files = list.data?.downloads ?? [];
  const chosen = s.file ? files.find((f) => f.key === s.file!.key) : undefined;
  // The file this block had: once it is removed from the website the server says when and by
  // whom (board "Download block, file removed").
  const [had, setHad] = useState<string | null>(s.file?.key ?? null);
  if (s.file && had !== s.file.key) setHad(s.file.key);
  const gone = !s.file && had ? files.find((f) => f.key === had) : undefined;
  const max = size(SITE_BLOCK_LIMITS.downloadBytes);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if ((file.type && file.type !== "application/pdf") || !/\.pdf$/i.test(file.name)) {
      setRefused({
        name: file.name,
        detail: `${(file.name.split(".").pop() ?? "").toUpperCase()} · ${size(file.size)}`,
        why: t("console.website.blocks.download.notPdf"),
      });
      return;
    }
    if (file.size > SITE_BLOCK_LIMITS.downloadBytes) {
      setRefused({
        name: file.name,
        detail: `PDF · ${size(file.size)}`,
        why: t("console.website.blocks.download.tooBigWhy", { size: size(file.size), max }),
      });
      return;
    }
    setRefused(null);
    setProgress(0);
    try {
      const ref = await upload(file, { onProgress: setProgress });
      const d = await register.mutateAsync({ fileId: ref.id, name: downloadName(file.name) });
      onChange({ ...s, file: { key: d.key, name: d.name } });
    } catch (e) {
      notify.apiError(e);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="grid gap-5">
      {!s.file ? (
        <Notice kind="info">
          {t("console.website.blocks.download.noFile")}
          {gone?.removedAt
            ? ` ${
                gone.removedByName
                  ? t("console.website.blocks.download.removedBy", {
                      when: formatDateTime(gone.removedAt),
                      name: gone.removedByName,
                    })
                  : t("console.website.blocks.download.removedAt", {
                      when: formatDateTime(gone.removedAt),
                    })
              }`
            : ""}
        </Notice>
      ) : null}
      <LangText
        {...lp}
        isRequired
        help={t("console.website.blocks.download.titleHelp")}
        label={t("console.website.embed.title")}
        maxLength={SITE_BLOCK_LIMITS.blockTitle}
        value={s.title}
        onChange={(title) => onChange({ ...s, title })}
      />
      <div className="grid gap-2">
        <span className="type-small font-medium!">{t("console.website.blocks.download.file")}</span>
        {s.file ? (
          <div className="flex items-start gap-3 rounded-surface border border-separator bg-surface p-3">
            <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="type-small break-all font-medium!" dir="ltr">
                {s.file.name}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="type-caption text-muted tabular-nums">{fileLine(chosen, t)}</span>
                <FileState file={chosen} />
              </span>
            </span>
          </div>
        ) : null}
        {progress !== null ? (
          <ProgressBar
            aria-label={t("console.website.blocks.download.uploading")}
            maxValue={1}
            value={progress}
          >
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <DropZone>
              <DropZone.Trigger>
                {s.file
                  ? t("console.website.blocks.download.replace")
                  : t("console.website.blocks.download.choose")}
              </DropZone.Trigger>
              <DropZone.Input
                accept="application/pdf"
                aria-label={
                  s.file
                    ? t("console.website.blocks.download.replace")
                    : t("console.website.blocks.download.choose")
                }
                onSelect={(picked) => void pick(picked[0])}
              />
            </DropZone>
            {s.file ? (
              <Button size="sm" variant="tertiary" onPress={() => onChange({ ...s, file: null })}>
                {t("console.website.blocks.download.removeFile")}
              </Button>
            ) : null}
          </div>
        )}
        <p className="type-caption text-muted">
          {s.file
            ? t("console.website.blocks.download.helpReplace", { max })
            : t("console.website.blocks.download.help", { max })}
        </p>
        {refused ? (
          <div className="grid gap-1 rounded-surface border border-danger/40 bg-danger-soft/30 p-3">
            <span className="type-small break-all font-medium!" dir="ltr">
              {refused.name}
            </span>
            <span className="type-caption text-muted" dir="ltr">
              {refused.detail}
            </span>
            <FieldProblem>{refused.why}</FieldProblem>
          </div>
        ) : null}
        {chosen?.state === "failed" ? (
          <FieldProblem>{t("console.website.blocks.download.virus")}</FieldProblem>
        ) : null}
        {files.filter((f) => !f.removed).length > 0 && !s.file ? (
          <EnumCombobox
            label={t("console.website.blocks.download.earlier")}
            options={files
              .filter((f) => !f.removed)
              .map((f) => ({
                id: f.key,
                label: f.name,
                description: f.bytes ? size(f.bytes) : undefined,
              }))}
            value={null}
            onChange={(key) => {
              const f = files.find((x) => x.key === key);
              if (f) onChange({ ...s, file: { key: f.key, name: f.name } });
            }}
          />
        ) : null}
      </div>
      <LangText
        {...lp}
        label={t("console.website.blocks.download.label")}
        maxLength={SITE_BLOCK_LIMITS.downloadLabel}
        placeholder={t("console.website.blocks.download.labelExample")}
        value={s.label}
        onChange={(label) => onChange({ ...s, label })}
      />
      <SavedLine state={s.file ? "saved" : "nothing"} />
      {s.file ? (
        <p className="type-caption text-muted">
          {t("console.website.blocks.download.copiedAtPublish")}
        </p>
      ) : null}
    </div>
  );
}
