#!/usr/bin/env node
/*
 * Compiles gettext .po files into .mo files with no dependency (msgfmt is not needed). Handles what
 * this plugin's files use: msgid and msgstr, split over quoted lines, with escapes. No plurals, no
 * contexts. Usage: node po2mo.mjs <file.po> [<out.mo>]   or   node po2mo.mjs --dir <languages folder>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const unquote = (s) => JSON.parse(`"${s.slice(1, -1).replace(/\\(?!["\\nrt])/g, "\\\\")}"`);

/** Parses a .po file into [msgid, msgstr] pairs (the header is the entry with an empty msgid). */
export function parsePo(text) {
  const entries = [];
  let cur = null;
  let field = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) {
      if (!line && cur && cur.msgstr !== null) {
        entries.push(cur);
        cur = null;
      }
      continue;
    }
    const m = /^(msgid|msgstr)\s+(".*")$/.exec(line);
    if (m) {
      if (m[1] === "msgid") {
        if (cur) entries.push(cur);
        cur = { msgid: unquote(m[2]), msgstr: null };
      } else if (cur) cur.msgstr = unquote(m[2]);
      field = m[1];
      continue;
    }
    if (line.startsWith('"') && cur && field) cur[field] = (cur[field] ?? "") + unquote(line);
    else throw new Error(`Unsupported line in .po: ${line.slice(0, 40)}`);
  }
  if (cur) entries.push(cur);
  return entries.map((e) => [e.msgid, e.msgstr ?? ""]);
}

/** Builds the binary .mo (little endian, no hash table) from pairs; untranslated entries are left out. */
export function buildMo(pairs) {
  const kept = pairs
    .filter(([id, str]) => str !== "" || id === "")
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const ids = kept.map(([id]) => Buffer.from(id, "utf8"));
  const strs = kept.map(([, str]) => Buffer.from(str, "utf8"));
  const n = kept.length;
  const idsStart = 28;
  const strsStart = idsStart + n * 8;
  let offset = strsStart + n * 8;
  const idTable = [];
  const strTable = [];
  const chunks = [];
  for (const b of ids) {
    idTable.push([b.length, offset]);
    chunks.push(b, Buffer.from([0]));
    offset += b.length + 1;
  }
  for (const b of strs) {
    strTable.push([b.length, offset]);
    chunks.push(b, Buffer.from([0]));
    offset += b.length + 1;
  }
  const head = Buffer.alloc(strsStart + n * 8);
  head.writeUInt32LE(0x950412de, 0);
  head.writeUInt32LE(0, 4);
  head.writeUInt32LE(n, 8);
  head.writeUInt32LE(idsStart, 12);
  head.writeUInt32LE(strsStart, 16);
  head.writeUInt32LE(0, 20);
  head.writeUInt32LE(0, 24);
  idTable.forEach(([len, off], i) => {
    head.writeUInt32LE(len, idsStart + i * 8);
    head.writeUInt32LE(off, idsStart + i * 8 + 4);
  });
  strTable.forEach(([len, off], i) => {
    head.writeUInt32LE(len, strsStart + i * 8);
    head.writeUInt32LE(off, strsStart + i * 8 + 4);
  });
  return Buffer.concat([head, ...chunks]);
}

/** Reads a .mo back into a Map (for the tests). */
export function readMo(buf) {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x950412de) throw new Error("Not a little-endian .mo");
  const n = buf.readUInt32LE(8);
  const o = buf.readUInt32LE(12);
  const t = buf.readUInt32LE(16);
  const map = new Map();
  for (let i = 0; i < n; i++) {
    const idLen = buf.readUInt32LE(o + i * 8);
    const idOff = buf.readUInt32LE(o + i * 8 + 4);
    const sLen = buf.readUInt32LE(t + i * 8);
    const sOff = buf.readUInt32LE(t + i * 8 + 4);
    map.set(buf.toString("utf8", idOff, idOff + idLen), buf.toString("utf8", sOff, sOff + sLen));
  }
  return map;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const args = process.argv.slice(2);
  if (args[0] === "--dir") {
    for (const f of readdirSync(args[1]).filter((x) => x.endsWith(".po"))) {
      const out = join(args[1], f.replace(/\.po$/, ".mo"));
      writeFileSync(out, buildMo(parsePo(readFileSync(join(args[1], f), "utf8"))));
    }
  } else {
    const out = args[1] ?? args[0].replace(/\.po$/, ".mo");
    writeFileSync(out, buildMo(parsePo(readFileSync(args[0], "utf8"))));
  }
}
