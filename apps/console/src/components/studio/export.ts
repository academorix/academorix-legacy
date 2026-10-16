import { printDocument } from "../../lib/desktop/print.ts";
import { IS_DESKTOP_BUILD } from "../../lib/desktop/runtime.ts";
import { saveDataUrl, saveFile } from "../../lib/desktop/save-file.ts";

/*
 * Board export. PNG: the canvas rendered at print resolution. PDF: the same image in a
 * print-ready page handed to the browser's print dialog ("Save as PDF") through a hidden
 * iframe — no PDF library, no pop-up blocker.
 */

export const safeName = (title: string) =>
  title
    .replace(/[^\w\- ]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase() || "board";

export function downloadPng(dataUrl: string, title: string) {
  void saveDataUrl(`${safeName(title)}.png`, dataUrl);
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
  void saveFile(`${safeName(title)}.svg`, doc, "image/svg+xml");
}

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Opens the print dialog with the board image, title and optional notes (one page, landscape). */
export function printPdf(dataUrl: string, title: string, lines: readonly string[] = []) {
  // The desktop webview can't print an iframe: print the board as its own document in the page.
  if (IS_DESKTOP_BUILD) {
    printBoardInPage(dataUrl, title, lines);
    return;
  }
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, {
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "0",
    height: "0",
    border: "0",
  });
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title>
<style>
  @page { size: landscape; margin: 12mm; }
  body { font-family: Barlow, system-ui, sans-serif; margin: 0; color: #141612; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  img { width: 100%; max-height: 150mm; object-fit: contain; display: block; }
  ul { margin: 10px 0 0; padding-left: 18px; font-size: 12px; }
  footer { margin-top: 8px; font-size: 10px; color: #666; }
</style></head><body>
<h1>${escape(title)}</h1>
<img alt="${escape(title)}" src="${dataUrl}">
${lines.length ? `<ul>${lines.map((l) => `<li>${escape(l)}</li>`).join("")}</ul>` : ""}
<footer>Academorix Coach Studio</footer>
</body></html>`);
  doc.close();
  const img = doc.querySelector("img");
  const go = () => {
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 1000);
  };
  if (img && !img.complete) img.onload = go;
  else go();
}

/** Desktop: the board, title and notes as a `.print-doc` node under <body>, printed alone. */
function printBoardInPage(dataUrl: string, title: string, lines: readonly string[]) {
  const root = document.createElement("div");
  root.className = "print-doc";
  root.setAttribute("aria-hidden", "true");
  const h1 = document.createElement("h1");
  h1.textContent = title;
  const img = document.createElement("img");
  img.alt = title;
  img.src = dataUrl;
  img.style.width = "100%";
  img.style.maxHeight = "150mm";
  img.style.objectFit = "contain";
  root.append(h1, img);
  if (lines.length) {
    const ul = document.createElement("ul");
    for (const l of lines) {
      const li = document.createElement("li");
      li.textContent = l;
      ul.append(li);
    }
    root.append(ul);
  }
  document.body.append(root);
  const remove = () => {
    root.remove();
    window.removeEventListener("afterprint", remove);
  };
  window.addEventListener("afterprint", remove);
  setTimeout(remove, 5 * 60_000 + 1000);
  void printDocument(root);
}
