#!/usr/bin/env node
// Academorix file contract:
// Purpose: helps the owner turn his own athletes export into the athletes import template: fills a missing last name from the guardian's last name and a missing gender from "Boys" or "Girls" in the team name, and lists the rows that still need a person's answer.
// Boundary: runs on the owner's machine on a file he names; reads that one file and creates one new output file readable by him alone (it refuses an output that is the input or already exists, or that lies inside a git work tree, and it stops without writing when a row has more cells than the header, when a quote is stray or left open, or when the header has no last_name or gender column); prints counts and line numbers only, never a name, address or any cell; invents nothing (a row it cannot decide stays empty and is reported); never runs on a deployed host and is never run by an agent on real data.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/runbooks/oryx-import-rehearsal.md (gaps G1 and G2)
//
//   node packages/academorix/cli/bin/academorix.mjs deploy oryx-prepare-athletes --in athletes-export.csv --out athletes-for-import.csv
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Parses CSV text (quoted cells, doubled quotes, CRLF) into rows of cells. When `startLines` is an array, the
 * line of the file each returned row starts on is pushed to it (a quoted cell may hold line breaks). When `problems`
 * is an array, a quote in the middle of an unquoted cell ("stray quote") and a quote still open at the end of the
 * file ("unterminated quote") are pushed to it as `{ line, kind }`; the quote is then read as a plain character,
 * so a caller that stops on any problem never lets one bad cell swallow the rows after it.
 */
export function parseCsv(text, startLines = null, problems = null) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // Excel's UTF-8 byte-order mark
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const keep = () => {
    if (row.some((x) => x !== "")) {
      rows.push(row);
      startLines?.push(rowLine);
    }
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else {
        if (c === "\n") line++;
        cell += c;
      }
    } else if (c === '"') {
      if (cell === "") quoted = true;
      else {
        problems?.push({ line, kind: "stray quote" });
        cell += c;
      }
    } else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      keep();
      row = [];
      line++;
      rowLine = line;
    } else cell += c;
  }
  if (quoted) problems?.push({ line, kind: "unterminated quote" });
  if (cell !== "" || row.length) {
    row.push(cell);
    keep();
  }
  return rows;
}

/** Writes rows as CSV, quoting a cell that holds a comma, a quote or a line break. */
export function toCsv(rows) {
  const q = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(q).join(",")).join("\n");
}

/** "male" or "female" when the team name says so (Boys, Girls, Men, Women, in any case), else null. */
export function genderFromTeam(team) {
  const t = ` ${String(team ?? "").toLowerCase()} `;
  const female = /\b(girls?|women|womens|female)\b/.test(t);
  const male = /\b(boys?|men|mens|male)\b/.test(t);
  if (female && !male) return "female";
  if (male && !female) return "male";
  return null;
}

/**
 * Fills what can be decided from the row itself. Returns the new rows (header first) and, per kind, the
 * line numbers (1 is the header, so the first data row is line 2) that still need an answer.
 */
export function prepare(rows, startLines = []) {
  const [header, ...body] = rows;
  // "Last Name", "last-name" and "LAST_NAME" all name the column last_name.
  const norm = (h) =>
    h
      .replace(/^\uFEFF/, "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
  const at = (name) => header.findIndex((h) => norm(h) === name);
  const col = {
    last: at("last_name"),
    gender: at("gender"),
    guardianLast: at("guardian_last_name"),
    team: at("team"),
  };
  const out = [header];
  const report = {
    filledLastName: 0,
    filledGender: 0,
    needLastName: [],
    needGender: [],
    // Rows with more cells than the header: the extra cells would be lost, so the caller must stop.
    tooWide: [],
    // Expected columns the header does not have: the report cannot decide anything for them, so the caller must say so.
    missingRequired: ["last_name", "gender"].filter((n) => at(n) < 0),
    missingHelpers: ["guardian_last_name", "team"].filter((n) => at(n) < 0),
  };
  body.forEach((cells, i) => {
    const line = startLines[i + 1] ?? i + 2;
    if (cells.length > header.length)
      report.tooWide.push({ line, extra: cells.length - header.length });
    const r = header.map((_, k) => cells[k] ?? "");
    if (col.last >= 0 && r[col.last].trim() === "") {
      const g = col.guardianLast >= 0 ? r[col.guardianLast].trim() : "";
      if (g) {
        r[col.last] = g;
        report.filledLastName++;
      } else report.needLastName.push(line);
    }
    if (col.gender >= 0 && r[col.gender].trim() === "") {
      const g = col.team >= 0 ? genderFromTeam(r[col.team]) : null;
      if (g) {
        r[col.gender] = g;
        report.filledGender++;
      } else report.needGender.push(line);
    }
    out.push(r);
  });
  return { rows: out, report };
}

/** True when `dir` or one of its parents is inside a git work tree (has a .git entry). */
export function insideGitWorkTree(dir) {
  let cur = resolve(dir);
  for (;;) {
    if (existsSync(join(cur, ".git"))) return true;
    const up = dirname(cur);
    if (up === cur) return false;
    cur = up;
  }
}

/**
 * Why `output` may not be written, or null when it may: it is the input (by path or by file), it already exists,
 * its folder does not exist, or it lies inside a git work tree (a work tree is shared and pushed; the output holds
 * the owner's people).
 */
export function checkOutputPath(input, output) {
  const out = resolve(output);
  const inp = resolve(input);
  if (out === inp) return "the output is the input: refusing to overwrite the export";
  const folder = dirname(out);
  if (!existsSync(folder)) return "the output folder does not exist";
  let same = false;
  try {
    same =
      existsSync(out) &&
      statSync(out).ino === statSync(inp).ino &&
      statSync(out).dev === statSync(inp).dev;
  } catch {
    same = false;
  }
  if (same) return "the output is the input file (a link to it): refusing to overwrite the export";
  if (existsSync(out))
    return "the output already exists: refusing to overwrite; choose a new name or delete it yourself";
  if (insideGitWorkTree(realpathSync(folder)))
    return "the output is inside a git work tree: choose a folder outside every repository (your own Oryx folder)";
  return null;
}

function main(argv) {
  const arg = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
  const input = arg("--in");
  const output = arg("--out");
  if (!input || !output) {
    console.error("usage: oryx-prepare-athletes.mjs --in <export.csv> --out <for-import.csv>");
    process.exit(2);
  }
  const refusal = checkOutputPath(input, output);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  const startLines = [];
  const problems = [];
  const rows = parseCsv(readFileSync(input, "utf8"), startLines, problems);
  if (!rows.length) {
    console.error("the file has no rows");
    process.exit(1);
  }
  if (problems.length) {
    // A stray or unterminated quote would make one cell swallow the rows after it: stop, write nothing.
    console.error(
      `stopped: ${problems.length} quote problem(s) in the file; nothing was written. File lines: ${problems.map((x) => `${x.line} (${x.kind})`).join(", ")}`,
    );
    process.exit(1);
  }
  const { rows: fixed, report } = prepare(rows, startLines);
  if (report.tooWide.length) {
    // A row with more cells than the header would lose cells: stop and say where, write nothing.
    const lost = report.tooWide.reduce((n, r) => n + r.extra, 0);
    console.error(
      `stopped: ${report.tooWide.length} rows have more cells than the header, ${lost} cells would be lost; nothing was written. File lines: ${report.tooWide.map((r) => r.line).join(", ")}`,
    );
    process.exit(1);
  }
  if (report.missingRequired.length) {
    // Without these columns nothing can be decided, and "none still needed" would read as "all rows are fine".
    console.error(
      `stopped: the header has no column named ${report.missingRequired.join(" or ")} (capital letters, spaces and hyphens do not matter); nothing was written`,
    );
    process.exit(1);
  }
  // Create only (never overwrite), readable by the owner alone.
  writeFileSync(resolve(output), `${toCsv(fixed)}\n`, { flag: "wx", mode: 0o600 });
  console.log(
    `rows: ${fixed.length - 1}; last name filled from the guardian: ${report.filledLastName}; gender filled from the team name: ${report.filledGender}`,
  );
  for (const n of report.missingHelpers)
    console.log(`note: no ${n} column, so nothing could be filled from it`);
  console.log(`still need a last name (lines): ${report.needLastName.join(", ") || "none"}`);
  console.log(`still need a gender (lines): ${report.needGender.join(", ") || "none"}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
