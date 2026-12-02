/*
 * Re-renders the sample documents the demo seed uploads (services/platform/service-kit/seed/demo-pdf.ts) into
 * services/platform/service-kit/seed/assets/documents/, for anyone who wants to see them without running the
 * seed. The seed renders its own copy per athlete at run time; these are made out to one
 * fictional athlete. `pnpm --filter @academorix/backend seed:documents`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  demoDocumentFileName,
  renderDemoDocumentPdf,
} from "../platform/service-kit/seed/demo-pdf.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../platform/service-kit/seed/assets/documents");
mkdirSync(out, { recursive: true });

const athlete = { athleteName: "Adam Al Mansoori", dateOfBirth: "2017-04-14", gender: "male" };
const samples = [
  { kind: "birth_certificate", number: "BC-2017-004512", issuedOn: "2017-04-26", expiresOn: null },
  { kind: "passport", number: "DM4401927", issuedOn: "2025-02-10", expiresOn: "2030-02-09" },
  {
    kind: "national_id",
    number: "784-2017-5512093-4",
    issuedOn: "2025-06-01",
    expiresOn: "2028-05-31",
  },
  {
    kind: "medical_form",
    number: "PPE-2026-0412",
    issuedOn: "2026-08-20",
    expiresOn: "2027-08-20",
    extra: [
      ["Assessment", "Pre-participation screening — fit to train and compete"],
      ["Notes", "Mild asthma — inhaler in kit bag"],
    ],
  },
] as const;

for (const s of samples) {
  const bytes = renderDemoDocumentPdf({ ...athlete, ...s });
  const file = resolve(out, demoDocumentFileName(s.kind, athlete.athleteName));
  writeFileSync(file, bytes);
  console.log(`${file} (${bytes.length} bytes)`);
}
