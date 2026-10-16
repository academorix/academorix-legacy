import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { isDesktop, printPage } from "@/lib/desktop";
import { clearPrintJob, pageRule, printTitle, usePrintJob, type PrintJob } from "@/lib/print-job";

import { PrintDocument } from "./print-documents";

/*
 * Mounted once by the dashboard shell. When something calls `printDocument(doc)` the document
 * is rendered into `.print-root` (hidden on screen; for printing, `styles.css` hides everything
 * else while `<html data-print-job>` is set), the host waits until fonts and images are ready,
 * then opens the print dialog. The document is dropped afterwards so a child's name or a
 * payer's details do not stay in the page: a browser reports `afterprint`; the desktop app's
 * native dialog does not, so it keeps the document for a few minutes (the dialog may still be
 * open and paginating from it) and then drops it.
 */

const DESKTOP_KEEP_MS = 5 * 60_000;
const BROWSER_KEEP_MS = 2 * 60_000;

/** Fonts (Arabic included) and images (a board, a QR) must be laid out before paper is made. */
async function untilReady(root: HTMLElement): Promise<void> {
  await document.fonts?.ready;
  await Promise.all(
    [...root.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)),
  );
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

function PrintSurface({ job }: { job: PrintJob }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const html = document.documentElement;
    const previousTitle = document.title;
    html.setAttribute("data-print-job", job.doc.kind);
    document.title = printTitle(job.doc);

    let cancelled = false;
    const drop = () => clearPrintJob(job.id);
    const desktop = isDesktop();
    if (!desktop) window.addEventListener("afterprint", drop);
    const timer = setTimeout(drop, desktop ? DESKTOP_KEEP_MS : BROWSER_KEEP_MS);

    void untilReady(root)
      .then(() => (cancelled ? undefined : printPage()))
      .catch(() => drop());

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("afterprint", drop);
      html.removeAttribute("data-print-job");
      document.title = previousTitle;
    };
  }, [job]);

  return (
    <div ref={ref} aria-hidden="true" className="print-root">
      <style>{pageRule(job.doc.kind)}</style>
      <div className="print-doc">
        <PrintDocument doc={job.doc} printedAt={job.at} />
      </div>
    </div>
  );
}

export function PrintHost() {
  const job = usePrintJob();
  if (!job) return null;
  return createPortal(<PrintSurface key={job.id} job={job} />, document.body);
}
