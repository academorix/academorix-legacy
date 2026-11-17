/*
 * A minimal valid PDF 1.4 of lines of text: A4 landscape, Helvetica 9 pt, a title, pages of 38
 * lines. The base font holds ASCII only here, so any other character is written as `?` (the real
 * server draws the authority's own fonts); the demo's files are English.
 */

const LINES_PER_PAGE = 38;
const enc = new TextEncoder();

const latin1 = (s: string) =>
  [...s].map((ch) => (ch.codePointAt(0)! <= 126 && ch >= " " ? ch : "?")).join("");
const escape = (s: string) => latin1(s).replace(/([\\()])/g, "\\$1");

export function pdfBytes(title: string, lines: readonly string[]): Uint8Array {
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(lines.length, 1); i += LINES_PER_PAGE)
    pages.push(lines.slice(i, i + LINES_PER_PAGE));
  // Objects: 1 catalog, 2 pages, 3 font, then a page and its content per page.
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objects[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objects[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`;
  pages.forEach((page, i) => {
    const content = [
      "BT /F1 9 Tf 12 TL 36 560 Td",
      ...(i === 0 ? [`(${escape(title)}) Tj T*`, "T*"] : []),
      ...page.flatMap((l) => [`(${escape(l)}) Tj`, "T*"]),
      "ET",
    ].join("\n");
    objects[4 + i * 2] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objects[5 + i * 2] =
      `<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let n = 1; n < objects.length; n += 1) {
    offsets[n] = enc.encode(out).length;
    out += `${n} 0 obj\n${objects[n]}\nendobj\n`;
  }
  const xref = enc.encode(out).length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objects.length; n += 1)
    out += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc.encode(out);
}
