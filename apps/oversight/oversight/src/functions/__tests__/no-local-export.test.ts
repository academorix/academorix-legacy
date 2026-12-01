import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * A file is made by the server (an export job: `components/export-run/export-run.tsx`) or, where no server call can
 * make it, saved from bytes the page holds (`functions/save-file.function.ts`). The two old ways must not come back:
 * `downloadText` (a text file made on the device after a recorded export) and `recordReportExport` (the
 * deprecated call that only wrote a line of the exports log and left the file to the app).
 */

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FORBIDDEN = [
  { name: "downloadText", pattern: /\bdownloadText\b/ },
  { name: "recordReportExport", pattern: /\brecordReportExport\b/ },
  { name: "useRecordReportExport", pattern: /\buseRecordReportExport\b/ },
  { name: "an import of lib/download", pattern: /["']@\/lib\/download["']|["']\.\/download["']/ },
  // The academy's log of openings is the server's too (`requestOpeningsExport`): no CSV is made on the device.
  { name: "an import of lib/csv", pattern: /["']@\/lib\/csv["']|["']\.\/csv["']/ },
  { name: "a CSV made on the device", pattern: /\btoCsv\b/ },
];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

test("no screen or component makes a file on the device after a recorded export", () => {
  const found: string[] = [];
  for (const file of files(src)) {
    const text = readFileSync(file, "utf8");
    for (const { name, pattern } of FORBIDDEN)
      if (pattern.test(text)) found.push(`${relative(src, file)}: ${name}`);
  }
  assert.deepEqual(found, []);
});

test("the files of the app are saved through the one save helper and no other", () => {
  const saving = files(src).filter((file) =>
    /\bURL\.createObjectURL\b/.test(readFileSync(file, "utf8")),
  );
  const names = saving.map((f) => relative(src, f)).sort();
  // The save helper, the signed-link opener, the logo preview and a signed image (the inspector's photo at the
  // door) hold a blob of their own bytes.
  assert.deepEqual(names, [
    "components/signed-link/signed-link.tsx",
    "functions/save-file.function.ts",
  ]);
});
