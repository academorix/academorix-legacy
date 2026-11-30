import type { PublicDownloadSection } from "@academorix/domain";

import { siteDownloadHref } from "@/src/functions/site-download.function";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { blockWords, fill, BlocksSheet } from "./blocks";
import { SiteNavLink } from "../nav-link";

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
}: {
  s: PublicDownloadSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = blockWords(ctx);
  const f = s.file;
  // No file (still being checked, or removed): the block is not shown (board "The same page after
  // the file was removed").
  if (!f) return null;
  const title = t(ctx, s.title);
  const size = fileSize(f.bytes, w);
  // The button's own words are the academy's ("Download the timetable"); none = the catalogue's.
  const label = t(ctx, s.label) || w.downloadPdf;
  return (
    <Section className="st-block" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-sec-h">
        <span className="st-eyebrow">{w.download}</span>
      </div>
      <SiteNavLink
        plain
        aria-label={fill(w.downloadAria, { title, size: fill(w.pdfSize, { size }) })}
        className="st-card sx-dl"
        download={f.name}
        href={siteDownloadHref(f.key)}
        type="application/pdf"
      >
        <span aria-hidden="true" className="st-pict">
          <Ic name="file" />
        </span>
        <span className="col g2 grow" style={{ alignItems: "flex-start" }}>
          <b className="st-h4">
            <W ctx={ctx} v={s.title} />
          </b>
          <span className="st-meta">{fill(w.pdfSize, { size })}</span>
          {t(ctx, s.body) ? (
            <span className="st-small st-muted">
              <W ctx={ctx} v={s.body} />
            </span>
          ) : null}
        </span>
        <span aria-hidden="true" className="st-btn st-btn-sm">
          {label}
        </span>
      </SiteNavLink>
    </Section>
  );
}
