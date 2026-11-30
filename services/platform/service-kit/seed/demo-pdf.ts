/*
 * Small, obviously fictional sample PDFs for the demo world: a birth certificate, a passport
 * data page, an Emirates ID copy and a pre-participation medical form, each made out to one
 * demo athlete and watermarked "DEMO — FICTIONAL" across the page. The demo-world run renders
 * one per athlete and uploads it through the files service (the apps' upload path), so the
 * document records carry real files and signed URLs work. The rendered samples live in
 * services/platform/service-kit/seed/assets/documents/ (`pnpm --filter @academorix/backend seed:documents`
 * re-renders them) for anyone who wants to see what the seed uploads.
 *
 * A hand-written PDF 1.4 writer: two standard fonts (Helvetica, Helvetica-Bold, WinAnsi), lines,
 * rectangles and text. No dependency, deterministic bytes (no dates, no ids), a few KB a file.
 */

export type DemoDocumentKind = "birth_certificate" | "passport" | "national_id" | "medical_form";

export interface DemoDocumentInput {
  kind: DemoDocumentKind;
  /** The athlete the document is made out to. */
  athleteName: string;
  dateOfBirth: string;
  gender: string;
  /** The (fictional) document number shown on the page. */
  number: string;
  issuedOn: string;
  expiresOn: string | null;
  /** Extra rows for the medical form (examiner, findings). */
  extra?: readonly (readonly [string, string])[];
}

const TITLES: Record<DemoDocumentKind, { title: string; issuer: string; colour: string }> = {
  birth_certificate: {
    title: "Certificate of Birth",
    issuer: "Demo Registry of Births (fictional)",
    colour: "0.13 0.35 0.55",
  },
  passport: {
    title: "Passport — Data Page",
    issuer: "Demo Passport Office (fictional)",
    colour: "0.18 0.22 0.42",
  },
  national_id: {
    title: "Identity Card — Copy",
    issuer: "Demo Identity Authority (fictional)",
    colour: "0.05 0.45 0.38",
  },
  medical_form: {
    title: "Pre-participation Medical Form",
    issuer: "Elite Sports Academy — Demo Clinic (fictional)",
    colour: "0.55 0.13 0.20",
  },
};

/** The file name the seed uploads under ("medical-form-adam-al-mansoori.pdf"). */
export function demoDocumentFileName(kind: DemoDocumentKind, athleteName: string): string {
  const slug = athleteName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${kind.replace(/_/g, "-")}-${slug}.pdf`;
}

/** A PDF string literal in WinAnsi: escapes, em dash / middle dot mapped, other non-ASCII dropped. */
function pdfText(s: string): string {
  let out = "";
  for (const ch of s) {
    if (ch === "(" || ch === ")" || ch === "\\") out += `\\${ch}`;
    else if (ch === "—") out += "\\227";
    else if (ch === "–") out += "\\226";
    else if (ch === "·") out += "\\267";
    else if (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) < 127) out += ch;
    else out += "?";
  }
  return `(${out})`;
}

const text = (font: "F1" | "F2", size: number, x: number, y: number, s: string, rgb = "0 0 0") =>
  `BT ${rgb} rg /${font} ${size} Tf ${x} ${y} Td ${pdfText(s)} Tj ET`;

export function renderDemoDocumentPdf(d: DemoDocumentInput): Uint8Array {
  const meta = TITLES[d.kind];
  const W = 595;
  const H = 842;
  const ops: string[] = [];

  // Header band + titles.
  ops.push(`${meta.colour} rg 0 ${H - 120} ${W} 120 re f`);
  ops.push(text("F2", 22, 48, H - 62, meta.title, "1 1 1"));
  ops.push(text("F1", 11, 48, H - 86, meta.issuer, "1 1 1"));
  ops.push(text("F2", 10, W - 190, H - 62, "SAMPLE — NOT VALID", "1 0.85 0.35"));

  // The watermark: big, light, rotated 35° across the page (drawn first so text sits on top).
  const c = Math.cos((35 * Math.PI) / 180).toFixed(4);
  const s = Math.sin((35 * Math.PI) / 180).toFixed(4);
  ops.push(
    `BT 0.90 0.90 0.90 rg /F2 64 Tf ${c} ${s} -${s} ${c} 70 170 Tm ${pdfText("DEMO — FICTIONAL")} Tj ET`,
  );

  // The fields.
  const rows: [string, string][] = [
    ["Name", d.athleteName],
    ["Date of birth", d.dateOfBirth],
    ["Sex", d.gender === "female" ? "F" : d.gender === "male" ? "M" : "X"],
    ["Document number", d.number],
    ["Date of issue", d.issuedOn],
    ["Date of expiry", d.expiresOn ?? "Does not expire"],
    ...(d.extra ?? []).map(([k, v]) => [k, v] as [string, string]),
  ];
  // Identity documents keep the right-hand column for the photo box.
  const right = d.kind === "medical_form" ? W - 48 : W - 200;
  let y = H - 170;
  for (const [label, value] of rows) {
    ops.push(text("F1", 9, 48, y + 14, label.toUpperCase(), "0.45 0.45 0.45"));
    ops.push(text("F2", 13, 48, y - 2, value));
    ops.push(`0.80 0.80 0.80 RG 0.6 w 48 ${y - 10} m ${right} ${y - 10} l S`);
    y -= 46;
  }

  // A photo box (identity documents) or a signature line (the medical form).
  if (d.kind === "medical_form") {
    ops.push(`0 0 0 RG 0.8 w 48 ${y - 30} m 260 ${y - 30} l S`);
    ops.push(text("F1", 9, 48, y - 44, "Examining clinician (demo signature)", "0.45 0.45 0.45"));
    ops.push(text("F2", 12, 48, y - 22, "Dr. A. Example", "0.15 0.15 0.45"));
  } else {
    ops.push(`0.6 0.6 0.6 RG 1 w ${W - 178} ${H - 330} 130 160 re S`);
    ops.push(text("F1", 9, W - 158, H - 250, "PHOTO", "0.6 0.6 0.6"));
    ops.push(text("F1", 8, W - 168, H - 264, "(not a real person)", "0.6 0.6 0.6"));
  }

  // Footer.
  ops.push(`0.95 0.95 0.95 rg 0 0 ${W} 64 re f`);
  ops.push(
    text(
      "F1",
      8.5,
      48,
      38,
      "Fictional sample generated for the Academorix demo world. Not an official document;",
      "0.35 0.35 0.35",
    ),
  );
  ops.push(
    text(
      "F1",
      8.5,
      48,
      26,
      "every name, number and date on it is invented. DEMO — FICTIONAL.",
      "0.35 0.35 0.35",
    ),
  );

  const content = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    `<< /Title ${pdfText(`${meta.title} — ${d.athleteName} (DEMO, fictional)`)} /Producer (Academorix demo seed) >>`,
  ];
  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}
