import type { PublicDownloadSection } from "@academorix/domain";

import { siteDownloadHref } from "@/lib/site-download";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { blockWords, fill, BlocksSheet } from "./blocks";

/*
 * Download (canvas EditorEmbedBlocks "A PDF from your files, like a camp timetable"): the file's
 * card with its name and size and "Download PDF". The file is served by the academy's own host at
 * `/~dl/<key>` (app/site-download), which asks the API for it; it is never a bucket or outside
 * address. A file still being checked (or removed) shows a quiet line instead of the button.
 */

/** A size as the card writes it: "PDF · 240 KB", "PDF · 1.4 MB". */
export function fileSize(bytes: number, w: { kb: string; mb: string }): string {
  if (bytes < 1024 * 1024) return fill(w.kb, { n: Math.max(1, Math.round(bytes / 1024)) });
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return fill(w.mb, { n: mb.toFixed(1).replace(/\.0$/, "") });
}

export function DownloadSection({
  s,
  ctx,
  first,
}: {
  s: PublicDownloadSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = blockWords(ctx);
  const f = s.file;
  const H = first ? "h1" : "h2";
  return (
    <Section className="st-block" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-card st-dl">
        <span aria-hidden="true" className="st-pict">
          <Ic name="file" />
        </span>
        <div className="st-stack grow">
          <span className="st-eyebrow">{w.download}</span>
          <H className="st-h3">
            <W ctx={ctx} v={s.title} />
          </H>
          {t(ctx, s.body) ? (
            <p className="st-small st-muted">
              <W ctx={ctx} v={s.body} />
            </p>
          ) : null}
          {f ? (
            <span className="st-meta" dir="auto">
              {f.name} · {fill(w.pdfSize, { size: fileSize(f.bytes, w) })}
            </span>
          ) : (
            <span className="st-meta">{w.fileSoon}</span>
          )}
        </div>
        {f ? (
          <a
            className="st-btn"
            download={f.name}
            href={siteDownloadHref(f.key)}
            type="application/pdf"
          >
            <Ic name="file" size={18} />
            {w.downloadPdf}
          </a>
        ) : null}
      </div>
    </Section>
  );
}
