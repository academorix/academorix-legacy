/*
 * Board export. PNG / SVG: saved through `saveFile` (the OS save dialog in the desktop app). PDF:
 * the image, title and notes become a print document (`print-job`, one landscape page) handed
 * to the print dialog ("Save as PDF") — no PDF library, no pop-up blocker.
 */

import { printDocument } from "../../lib/print-job.ts";
import { dataUrlToBlob, saveFile } from "../../lib/save-file.ts";

export const safeName = (title: string) =>
  title
    .replace(/[^\w\- ]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase() || "board";

/** Save the board image (the OS save dialog in the desktop app, a download in a browser). */
export function downloadPng(dataUrl: string, title: string) {
  void saveFile(`${safeName(title)}.png`, dataUrlToBlob(dataUrl));
}

export function svgDocument(svg: string, title: string): string {
  const escaped = title
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const xmlDecl = `<?xml version="1.0" encoding="UTF-8"?>`;
  const titleTag = `<title>${escaped}</title>`;

  // Ensure xmlns is on the root svg element
  const svgWithNs = svg.includes('xmlns="http://www.w3.org/2000/svg"')
    ? svg
    : svg.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');

  // Insert title as first child of svg
  const svgWithTitle = svgWithNs.replace(/(<svg[^>]*>)/, `$1${titleTag}`);

  return `${xmlDecl}\n${svgWithTitle}`;
}

export function downloadSvg(svg: string, title: string) {
  const doc = svgDocument(svg, title);
  void saveFile(`${safeName(title)}.svg`, new Blob([doc], { type: "image/svg+xml" }));
}

/** Opens the print dialog with the board image, title and optional notes (one page, landscape). */
export function printPdf(dataUrl: string, title: string, lines: readonly string[] = []) {
  printDocument({ kind: "board", dataUrl, title, lines });
}
