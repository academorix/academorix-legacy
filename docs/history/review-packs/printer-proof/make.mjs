#!/usr/bin/env node
/*
 * Printer proof pack (ACA-121): writes proof-sheet.pdf, colours.md and pick-form.csv from colours.json
 * and the brand tokens (packages/academorix/brand/tokens.css). Sends nothing; writes only into this folder.
 *
 *   node docs/history/review-packs/printer-proof/make.mjs                    # draft sheet (no output profile)
 *   node docs/history/review-packs/printer-proof/make.mjs --check            # print the colours, write nothing
 *   node docs/history/review-packs/printer-proof/make.mjs --icc <cmyk.icc> [--condition FOGRA51] [--condition-info "PSO Coated v3"]
 *                                                                    # PDF/X-4 with that output intent
 *   --force  overwrite a pick-form.csv that has been filled in
 *
 * The PDF is written by hand (no PDF library in the workspace root): one A4 page with 3 mm bleed, the
 * CMYK builds as DeviceCMYK fills, each Pantone candidate as a Separation (spot ink, our CMYK build as the
 * alternate) and Barlow embedded as TrueType. Same input, same bytes.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");
const TOKENS = join(ROOT, "packages/academorix/brand/tokens.css");
const FONT_DATA = join(ROOT, "services/money/commerce/pdf/font-data.ts");

/* ── Colour ────────────────────────────────────────────────────────── */

/** The light-theme OKLCH value of a brand token (the first `--<token>:` in tokens.css). */
export function tokenOklch(css, token) {
  const m = new RegExp(
    `--${token}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*\\)`,
  ).exec(css);
  if (!m) throw new Error(`token --${token} has no oklch() value in tokens.css`);
  return { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) };
}

/** OKLCH to linear sRGB (Ottosson's OKLab matrices). Channels may fall outside 0..1. */
export function oklchToLinearSrgb({ l, c, h }) {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const encodeGamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** The screen hex (sRGB, clipped per channel) and whether the colour is inside sRGB at all. */
export function screenHex(oklch) {
  const lin = oklchToLinearSrgb(oklch);
  const inSrgb = lin.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  const hex = lin
    .map((v) =>
      Math.round(clamp01(encodeGamma(clamp01(v))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
  return { hex: `#${hex}`, inSrgb };
}

export const cmykLabel = ([c, m, y, k]) => `C${c} M${m} Y${y} K${k}`;
const isNoInk = (cmyk) => cmyk.every((v) => v === 0);

/** colours.json joined with the token values; throws on a bad entry. */
export function loadColours(spec, css) {
  return spec.colours.map((entry) => {
    if (!Array.isArray(entry.cmyk) || entry.cmyk.length !== 4)
      throw new Error(`${entry.name}: cmyk needs 4 values`);
    for (const v of entry.cmyk) {
      if (!Number.isInteger(v) || v < 0 || v > 100)
        throw new Error(`${entry.name}: cmyk values are whole percents`);
    }
    const total = entry.cmyk.reduce((s, v) => s + v, 0);
    if (total > 300) throw new Error(`${entry.name}: total ink ${total}% is over 300%`);
    if (entry.pantone.length > 3)
      throw new Error(`${entry.name}: at most 3 Pantone candidates fit the row`);
    const oklch = tokenOklch(css, entry.token);
    return { ...entry, oklch, ...screenHex(oklch), totalInk: total };
  });
}

/* ── Font (Barlow, from the commerce PDF fonts) ────────────────────── */

/** A WOFF 1.0 file back to its sfnt (TrueType) bytes. */
export function woffToSfnt(woff) {
  if (woff.toString("latin1", 0, 4) !== "wOFF") throw new Error("not a WOFF 1.0 file");
  const flavor = woff.readUInt32BE(4);
  const count = woff.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < count; i++) {
    const o = 44 + i * 20;
    const offset = woff.readUInt32BE(o + 4);
    const compLength = woff.readUInt32BE(o + 8);
    const origLength = woff.readUInt32BE(o + 12);
    const raw = woff.subarray(offset, offset + compLength);
    const data = compLength < origLength ? inflateSync(raw) : raw;
    if (data.length !== origLength) throw new Error("WOFF table length mismatch");
    tables.push({
      tag: woff.toString("latin1", o, o + 4),
      checksum: woff.readUInt32BE(o + 16),
      data,
    });
  }
  const entrySelector = Math.floor(Math.log2(count));
  const searchRange = 2 ** entrySelector * 16;
  const head = Buffer.alloc(12 + 16 * count);
  head.writeUInt32BE(flavor, 0);
  head.writeUInt16BE(count, 4);
  head.writeUInt16BE(searchRange, 6);
  head.writeUInt16BE(entrySelector, 8);
  head.writeUInt16BE(count * 16 - searchRange, 10);
  const parts = [head];
  let offset = head.length;
  tables.forEach((t, i) => {
    const r = 12 + i * 16;
    head.write(t.tag, r, "latin1");
    head.writeUInt32BE(t.checksum, r + 4);
    head.writeUInt32BE(offset, r + 8);
    head.writeUInt32BE(t.data.length, r + 12);
    const padded = Buffer.alloc(Math.ceil(t.data.length / 4) * 4);
    t.data.copy(padded);
    parts.push(padded);
    offset += padded.length;
  });
  return Buffer.concat(parts);
}

function sfntTable(sfnt, tag) {
  const count = sfnt.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const r = 12 + i * 16;
    if (sfnt.toString("latin1", r, r + 4) === tag) {
      const off = sfnt.readUInt32BE(r + 8);
      return sfnt.subarray(off, off + sfnt.readUInt32BE(r + 12));
    }
  }
  return null;
}

/** Code point to glyph id from the (3,1) or (0,3) format 4 cmap, or a format 12 one. */
function cmapLookup(sfnt) {
  const cmap = sfntTable(sfnt, "cmap");
  if (!cmap) throw new Error("font has no cmap");
  const n = cmap.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const platform = cmap.readUInt16BE(4 + i * 8);
    const encoding = cmap.readUInt16BE(6 + i * 8);
    const sub = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
    const format = sub.readUInt16BE(0);
    const unicode = (platform === 3 && (encoding === 1 || encoding === 10)) || platform === 0;
    if (!unicode) continue;
    if (format === 4) {
      const segX2 = sub.readUInt16BE(6);
      const ends = 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const ranges = deltas + segX2;
      return (cp) => {
        for (let s = 0; s < segX2; s += 2) {
          if (cp > sub.readUInt16BE(ends + s)) continue;
          const start = sub.readUInt16BE(starts + s);
          if (cp < start) return 0;
          const delta = sub.readInt16BE(deltas + s);
          const rangeOffset = sub.readUInt16BE(ranges + s);
          if (rangeOffset === 0) return (cp + delta) & 0xffff;
          const g = sub.readUInt16BE(ranges + s + rangeOffset + (cp - start) * 2);
          return g === 0 ? 0 : (g + delta) & 0xffff;
        }
        return 0;
      };
    }
    if (format === 12) {
      const groups = sub.readUInt32BE(12);
      return (cp) => {
        for (let g = 0; g < groups; g++) {
          const o = 16 + g * 12;
          const start = sub.readUInt32BE(o);
          if (cp >= start && cp <= sub.readUInt32BE(o + 4))
            return sub.readUInt32BE(o + 8) + (cp - start);
        }
        return 0;
      };
    }
  }
  throw new Error("font has no Unicode cmap");
}

/** Metrics for a WinAnsi TrueType font over printable ASCII (32..126), in 1/1000 em. */
export function fontMetrics(sfnt) {
  const head = sfntTable(sfnt, "head");
  const hhea = sfntTable(sfnt, "hhea");
  const hmtx = sfntTable(sfnt, "hmtx");
  const os2 = sfntTable(sfnt, "OS/2");
  const post = sfntTable(sfnt, "post");
  const upm = head.readUInt16BE(18);
  const scale = (v) => Math.round((v * 1000) / upm);
  const numH = hhea.readUInt16BE(34);
  const glyph = cmapLookup(sfnt);
  const widths = [];
  for (let cp = 32; cp <= 126; cp++) {
    const gid = glyph(cp);
    const w = gid === 0 ? null : hmtx.readUInt16BE(Math.min(gid, numH - 1) * 4);
    widths.push(w === null ? null : scale(w));
  }
  return {
    widths,
    ascent: scale(hhea.readInt16BE(4)),
    descent: scale(hhea.readInt16BE(6)),
    capHeight:
      os2 && os2.readUInt16BE(0) >= 2
        ? scale(os2.readInt16BE(88))
        : scale(hhea.readInt16BE(4) * 0.7),
    bbox: [36, 38, 40, 42].map((o) => scale(head.readInt16BE(o))),
    italicAngle: post ? post.readInt32BE(4) / 65536 : 0,
    weight: os2 ? os2.readUInt16BE(4) : 400,
  };
}

/** The Barlow faces the invoice PDFs already embed (OFL 1.1), as TrueType bytes. */
export function loadFonts(source = readFileSync(FONT_DATA, "utf8")) {
  const face = (key) => {
    const m = new RegExp(`"${key}":\\s*"([A-Za-z0-9+/=]+)"`).exec(source);
    if (!m) throw new Error(`font ${key} not found in font-data.ts`);
    const sfnt = woffToSfnt(Buffer.from(m[1], "base64"));
    return { sfnt, metrics: fontMetrics(sfnt) };
  };
  return {
    F1: { name: "Barlow-Regular", ...face("barlow-latin-400") },
    F2: { name: "Barlow-SemiBold", ...face("barlow-latin-600") },
  };
}

/* ── PDF ───────────────────────────────────────────────────────────── */

const MM = 72 / 25.4;
const BLEED = 3 * MM;
const TRIM_W = 210 * MM;
const TRIM_H = 297 * MM;
const num = (n) => String(Math.round(n * 1000) / 1000);
const pdfString = (s) => `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
const pdfName = (s) =>
  `/${s.replace(/[^A-Za-z0-9._-]/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, "0")}`)}`;

function uuidFrom(seed) {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** Checks a CMYK output ICC profile header: class prtr, colour space CMYK, signature acsp. */
export function checkIcc(icc) {
  if (icc.length < 128 || icc.toString("latin1", 36, 40) !== "acsp")
    throw new Error("not an ICC profile");
  if (icc.toString("latin1", 16, 20) !== "CMYK")
    throw new Error("the ICC profile is not a CMYK profile");
  if (icc.toString("latin1", 12, 16) !== "prtr")
    throw new Error("the ICC profile is not an output (printer) profile");
}

/**
 * The one-page proof sheet. `icc` (Buffer) makes it PDF/X-4 with that output intent; without it the
 * sheet is a draft with no output intent, which the footer says.
 */
export function buildPdf(
  colours,
  { fonts, proofDate, icc = null, condition = "FOGRA51", conditionInfo = "" },
) {
  const x = (mm) => BLEED + mm * MM;
  const top = (mm) => BLEED + TRIM_H - mm * MM;
  const ops = [];
  const spots = new Map();

  const measure = (str, font, size) =>
    [...str].reduce((s, ch) => s + fonts[font].metrics.widths[ch.charCodeAt(0) - 32], 0) *
    (size / 1000);
  const text = (xmm, ymm, size, str, font = "F1", maxMm = 180) => {
    for (const ch of str) {
      const code = ch.charCodeAt(0);
      if (code < 32 || code > 126 || fonts[font].metrics.widths[code - 32] === null) {
        throw new Error(`character ${JSON.stringify(ch)} cannot be set in ${font}: ${str}`);
      }
    }
    if (measure(str, font, size) > maxMm * MM)
      throw new Error(`line too long for ${maxMm} mm: ${str}`);
    ops.push(
      "0 0 0 1 k",
      "BT",
      `/${font} ${num(size)} Tf`,
      `${num(x(xmm))} ${num(top(ymm))} Td`,
      `${pdfString(str)} Tj`,
      "ET",
    );
  };
  const box = (xmm, ymm, wmm, hmm) =>
    `${num(x(xmm))} ${num(top(ymm + hmm))} ${num(wmm * MM)} ${num(hmm * MM)} re`;
  const fillCmyk = (xmm, ymm, wmm, hmm, cmyk) =>
    ops.push(`${cmyk.map((v) => num(v / 100)).join(" ")} k`, `${box(xmm, ymm, wmm, hmm)} f`);
  const outline = (xmm, ymm, wmm, hmm) =>
    ops.push("0 0 0 1 K", "0.4 w", `${box(xmm, ymm, wmm, hmm)} S`);
  const spot = (name, alternate) => {
    if (!spots.has(name)) spots.set(name, { key: `CS${spots.size + 1}`, alternate });
    return spots.get(name).key;
  };

  // Header.
  text(15, 16, 18, "Academorix colour proof", "F2");
  text(
    15,
    22.5,
    8.5,
    `Print test of the brand colours (ACA-121). A4, 3 mm bleed. Proof of ${proofDate}.`,
  );
  text(
    15,
    27,
    8.5,
    "Left: our CMYK build for coated stock. Middle: Pantone candidates, each a spot ink. Right: the screen value.",
  );
  text(
    15,
    31.5,
    8.5,
    icc
      ? `PDF/X-4. Output intent ${condition}${conditionInfo ? ` (${conditionInfo})` : ""}.`
      : "Draft: no output profile embedded yet. make.mjs --icc <profile> makes this sheet PDF/X-4.",
    "F2",
  );
  ops.push(
    "0 0 0 1 K",
    "0.3 w",
    `${num(x(15))} ${num(top(34.5))} m ${num(x(195))} ${num(top(34.5))} l S`,
  );

  // One row per colour.
  colours.forEach((c, i) => {
    const y = 38 + i * 30;
    if (isNoInk(c.cmyk)) {
      outline(15, y, 34, 22);
      text(15, y + 25.5, 6.5, "No ink: the paper white", "F1", 34);
    } else {
      fillCmyk(15, y, 34, 22, c.cmyk);
      text(15, y + 25.5, 6.5, `CMYK ${cmykLabel(c.cmyk)}`, "F1", 34);
    }
    c.pantone.forEach((p, j) => {
      const sx = 53 + j * 25;
      ops.push(`/${spot(p.name, c.cmyk)} cs 1 scn`, `${box(sx, y, 22, 22)} f`);
      text(sx, y + 25.5, 5.5, p.name, "F2", 24.5);
      text(sx, y + 28.5, 5.5, p.status, "F1", 24.5);
    });
    const oklch = `OKLCH ${c.oklch.l} ${c.oklch.c} ${c.oklch.h}`;
    text(131, y + 4, 11, c.name, "F2", 64);
    text(131, y + 9.5, 7.5, `--${c.token}   ${oklch}`, "F1", 64);
    text(
      131,
      y + 14,
      7.5,
      `Screen ${c.hex}${c.inSrgb ? " (sRGB)" : " (outside sRGB, clipped)"}`,
      "F1",
      64,
    );
    text(131, y + 18.5, 7.5, c.use, "F1", 64);
    if (!isNoInk(c.cmyk)) text(131, y + 23, 7.5, `Total ink ${c.totalInk}%`, "F1", 64);
  });

  // Process control strip.
  const strip = [
    ["C100", [100, 0, 0, 0]],
    ["M100", [0, 100, 0, 0]],
    ["Y100", [0, 0, 100, 0]],
    ["K100", [0, 0, 0, 100]],
    ["C50", [50, 0, 0, 0]],
    ["M50", [0, 50, 0, 0]],
    ["Y50", [0, 0, 50, 0]],
    ["K50", [0, 0, 0, 50]],
    ["C60 M40 Y40 K100", [60, 40, 40, 100]],
  ];
  text(15, 252, 7, "Process control: solids, 50% tints and the rich black of Night.", "F2");
  strip.forEach(([label, cmyk], i) => {
    const w = i === strip.length - 1 ? 26 : 12;
    fillCmyk(15 + i * 14, 254, w, 8, cmyk);
    text(15 + i * 14, 265, 5.5, label, "F1", w + 2);
  });

  // Footer.
  text(
    15,
    273,
    7,
    "The screen hex is the on-screen reference only: no CMYK build or ink reproduces Volt exactly.",
  );
  text(
    15,
    277,
    7,
    "Judge the proof under D50 light. Spot swatches use our CMYK build as their alternate; the plate is the ink.",
  );
  text(
    15,
    281,
    7,
    "Generated by docs/history/review-packs/printer-proof/make.mjs from colours.json and the brand tokens.",
  );

  // Objects.
  const objects = [];
  const add = (body) => objects.push(body); // the new length is the object number
  const stream = (dict, data, compress = true) => ({
    dict: compress ? `${dict} /Filter /FlateDecode` : dict,
    data: compress ? deflateSync(data, { level: 9 }) : data,
  });

  const fontRefs = {};
  for (const [key, f] of Object.entries(fonts)) {
    const file = add(stream(`/Length1 ${f.sfnt.length}`, f.sfnt));
    const m = f.metrics;
    const flags = 32 | (m.italicAngle !== 0 ? 64 : 0);
    const descriptor = add(
      `<< /Type /FontDescriptor /FontName /${f.name} /Flags ${flags} /FontBBox [${m.bbox.join(" ")}] ` +
        `/ItalicAngle ${m.italicAngle} /Ascent ${m.ascent} /Descent ${m.descent} /CapHeight ${m.capHeight} ` +
        `/StemV ${m.weight >= 600 ? 120 : 80} /FontFile2 ${file} 0 R >>`,
    );
    const widths = m.widths.map((w) => w ?? 0).join(" ");
    fontRefs[key] = add(
      `<< /Type /Font /Subtype /TrueType /BaseFont /${f.name} /FirstChar 32 /LastChar 126 ` +
        `/Widths [${widths}] /Encoding /WinAnsiEncoding /FontDescriptor ${descriptor} 0 R >>`,
    );
  }

  const csRefs = [];
  for (const [name, { key, alternate }] of spots) {
    const c1 = alternate.map((v) => num(v / 100)).join(" ");
    const fn = add(`<< /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [${c1}] /N 1 >>`);
    csRefs.push(`/${key} ${add(`[/Separation ${pdfName(name)} /DeviceCMYK ${fn} 0 R]`)} 0 R`);
  }

  const content = add(stream("", Buffer.from(ops.join("\n"), "latin1")));
  const fontList = Object.entries(fontRefs).map(([k, r]) => `/${k} ${r} 0 R`);
  const resources = `<< /Font << ${fontList.join(" ")} >> /ColorSpace << ${csRefs.join(" ")} >> >>`;
  const W = TRIM_W + 2 * BLEED;
  const H = TRIM_H + 2 * BLEED;
  const pagesRef = objects.length + 2;
  const page = add(
    `<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] ` +
      `/BleedBox [0 0 ${num(W)} ${num(H)}] /TrimBox [${num(BLEED)} ${num(BLEED)} ${num(BLEED + TRIM_W)} ${num(BLEED + TRIM_H)}] ` +
      `/Resources ${resources} /Contents ${content} 0 R >>`,
  );
  add(`<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`);

  const title = "Academorix colour proof";
  const producer = "Academorix printer-proof make.mjs";
  const creator = "docs/history/review-packs/printer-proof/make.mjs (ACA-121)";
  const isoDate = `${proofDate}T00:00:00Z`;
  const pdfDate = `D:${proofDate.replace(/-/g, "")}000000Z`;
  const seed = JSON.stringify(colours) + proofDate + (icc ? condition : "draft");
  const xmp = [
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"' +
      ' xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"' +
      ' xmlns:pdfxid="http://www.npes.org/pdfx/ns/id/">',
    "<dc:format>application/pdf</dc:format>",
    `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>`,
    `<xmp:CreateDate>${isoDate}</xmp:CreateDate><xmp:ModifyDate>${isoDate}</xmp:ModifyDate>`,
    `<xmp:MetadataDate>${isoDate}</xmp:MetadataDate><xmp:CreatorTool>${creator}</xmp:CreatorTool>`,
    `<pdf:Producer>${producer}</pdf:Producer><pdf:Trapped>False</pdf:Trapped>`,
    `<xmpMM:DocumentID>uuid:${uuidFrom(`doc${seed}`)}</xmpMM:DocumentID>`,
    `<xmpMM:InstanceID>uuid:${uuidFrom(`inst${seed}`)}</xmpMM:InstanceID>`,
    "<xmpMM:VersionID>1</xmpMM:VersionID><xmpMM:RenditionClass>default</xmpMM:RenditionClass>",
    icc ? "<pdfxid:GTS_PDFXVersion>PDF/X-4</pdfxid:GTS_PDFXVersion>" : "",
    "</rdf:Description></rdf:RDF></x:xmpmeta>",
    '<?xpacket end="w"?>',
  ]
    .filter(Boolean)
    .join("\n");
  const metadata = add(stream("/Type /Metadata /Subtype /XML", Buffer.from(xmp, "utf8"), false));
  let intents = "";
  if (icc) {
    checkIcc(icc);
    const profile = add(stream("/N 4", icc));
    const intent = add(
      `<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier ${pdfString(condition)} ` +
        `/RegistryName (http://www.color.org) /Info ${pdfString(conditionInfo || condition)} /DestOutputProfile ${profile} 0 R >>`,
    );
    intents = ` /OutputIntents [${intent} 0 R]`;
  }
  const catalog = add(
    `<< /Type /Catalog /Pages ${pagesRef} 0 R /Metadata ${metadata} 0 R${intents} >>`,
  );
  const info = add(
    `<< /Title ${pdfString(title)} /Creator ${pdfString(creator)} /Producer ${pdfString(producer)} ` +
      `/CreationDate (${pdfDate}) /ModDate (${pdfDate}) /Trapped /False >>`,
  );

  // Serialise.
  const chunks = [Buffer.from("%PDF-1.6\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  let length = chunks[0].length;
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(length);
    const parts =
      typeof body === "string"
        ? [Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, "latin1")]
        : [
            Buffer.from(
              `${i + 1} 0 obj\n<< ${body.dict} /Length ${body.data.length} >>\nstream\n`,
              "latin1",
            ),
            body.data,
            Buffer.from("\nendstream\nendobj\n", "latin1"),
          ];
    for (const p of parts) {
      chunks.push(p);
      length += p.length;
    }
  });
  const id = createHash("md5").update(Buffer.concat(chunks)).digest("hex");
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R /ID [<${id}> <${id}>] >>`,
    "startxref",
    String(length),
    "%%EOF",
    "",
  ].join("\n");
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

/* ── colours.md and pick-form.csv ──────────────────────────────────── */

const csvCell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export const PICK_HEADER = [
  "Colour",
  "Token",
  "Screen hex",
  "CMYK build",
  "Pantone candidates",
  "Coated pick",
  "Uncoated pick",
  "CMYK build OK on coated (Yes/No)",
  "CMYK build OK on uncoated (Yes/No)",
  "Note",
  "Picked by",
  "Date",
];

export function pickForm(colours) {
  const rows = colours.map((c) => [
    c.name,
    `--${c.token}`,
    c.hex,
    isNoInk(c.cmyk) ? "no ink (paper)" : cmykLabel(c.cmyk),
    c.pantone.length ? c.pantone.map((p) => p.name).join(" / ") : "none (stock)",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  return `${[PICK_HEADER, ...rows].map((r) => r.map(csvCell).join(",")).join("\n")}\n`;
}

export function coloursMd(colours, proofDate) {
  const lines = [
    "# Brand colours for print (generated)",
    "",
    `Written by \`make.mjs\` from \`colours.json\` and \`packages/academorix/brand/tokens.css\` (proof of ${proofDate}). Do not edit by hand.`,
    "",
    "| Colour | Token | OKLCH | Screen hex | In sRGB | CMYK build (coated) | Total ink | Pantone candidates |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const c of colours) {
    const pantone = c.pantone.length
      ? c.pantone.map((p) => `${p.name} (${p.status})`).join("; ")
      : "none: the stock";
    const cmyk = isNoInk(c.cmyk) ? "no ink" : cmykLabel(c.cmyk);
    lines.push(
      `| ${c.name} | \`--${c.token}\` | ${c.oklch.l} ${c.oklch.c} ${c.oklch.h} | \`${c.hex}\` | ${c.inSrgb ? "yes" : "no (clipped)"} | ${cmyk} | ${c.totalInk}% | ${pantone} |`,
    );
  }
  const notes = colours.flatMap((c) =>
    c.pantone.filter((p) => p.note).map((p) => `- ${c.name}, ${p.name}: ${p.note}`),
  );
  if (notes.length) lines.push("", "## Notes", "", ...notes);
  return `${lines.join("\n")}\n`;
}

/* ── Main ──────────────────────────────────────────────────────────── */

function main(argv) {
  const flag = (name) => argv.includes(name);
  const value = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const spec = JSON.parse(readFileSync(join(HERE, "colours.json"), "utf8"));
  const colours = loadColours(spec, readFileSync(TOKENS, "utf8"));
  const fonts = loadFonts();
  const iccPath = value("--icc");
  const icc = iccPath ? readFileSync(iccPath) : null;
  const pdf = buildPdf(colours, {
    fonts,
    proofDate: spec.proofDate,
    icc,
    condition: value("--condition") ?? "FOGRA51",
    conditionInfo: value("--condition-info") ?? "",
  });
  for (const c of colours) {
    process.stdout.write(
      `${c.name.padEnd(11)} ${c.hex} ${c.inSrgb ? "sRGB   " : "clipped"} ${cmykLabel(c.cmyk)}\n`,
    );
  }
  process.stdout.write(
    `proof-sheet.pdf: ${pdf.length} bytes, ${icc ? "PDF/X-4" : "draft (no output profile)"}\n`,
  );
  if (flag("--check")) return;

  const form = pickForm(colours);
  const formPath = join(HERE, "pick-form.csv");
  if (existsSync(formPath) && readFileSync(formPath, "utf8") !== form && !flag("--force")) {
    console.error(
      "pick-form.csv differs from a blank form (filled in?): left as is. Pass --force to overwrite.",
    );
  } else {
    writeFileSync(formPath, form);
  }
  writeFileSync(join(HERE, "proof-sheet.pdf"), pdf);
  writeFileSync(join(HERE, "colours.md"), coloursMd(colours, spec.proofDate));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
