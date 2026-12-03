import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_CONNECTOR_GRANT_DAYS,
  AI_CONNECTOR_SCOPES,
  RETENTION_WINDOWS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { THREATS } from "../../modules/ai_consent/functions/security/threats";

/*
 * ACA-2752 done-when: each DPIA row for the AI surface names what is sent, to whom, for how long and the
 * control in code. The addendum is a draft (Layla drafts; the owner signs before launch and counsel reviews
 * after it, owner decision 2 Dec 2026). The owner approved section 18 directly on 2 Dec 2026 (FIG-88), so
 * the owner row is the one sign-off row with a result; this test fails if any other row is filled or the
 * draft is ticked off. It ties the text to the code: the cited files exist, the cited controls
 * are exported, and the numbers match the constants. Since 2 Dec every row also carries the processing,
 * data categories, lawful basis, recipients, retention, controls with file and line, flag defaults, audit
 * and gaps, and two rows were added (R10 in-app, R11 the other channels in the code).
 */

/** `services/academorix/assistant/src`: the threat register names its modules and tests from here. */
const assistant = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** The repository root (src, assistant, academorix, services, root). */
const root = resolve(assistant, "../../../..");
const doc = readFileSync(
  resolve(
    root,
    "apps/academorix/docs/src/internal/policies/dpia-ai-surface-addendum-2026-11-29.md",
  ),
  "utf8",
);

const ROWS: readonly string[] = ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9"];

/** The lines every row carries, in order. */
const LINES: readonly string[] = [
  "**What is sent:**",
  "**To whom:**",
  "**For how long:**",
  "**Control in code, built today:**",
  "**Control in code, built by the issue named:**",
  "**Flag:**",
  "**Residual risk:**",
  "**TO CONFIRM:**",
];

/** The lines every row carries since 2 Dec, after the eight above. */
const LINES_2DEC: readonly string[] = [
  "**Processing and purpose:**",
  "**Data categories:**",
  "**Lawful basis:**",
  "**Recipients, processors and region:**",
  "**Retention as built:**",
  "**Controls in code at `8f4ed9f84c`:**",
  "**Flag defaults (development / staging / production):**",
  "**Audit:**",
  "**Gaps:**",
];

/** The rows added on 2 Dec, under sections 13a and 13b (numbered so the earlier sections keep theirs). */
const ADDED_ROWS: readonly string[] = ["R10", "R11"];

/** Where AI requests are processed: the one sentence settled for every surface (ACA-2817, 29 Nov). */
const WHERE_AI_RUNS =
  "Academorix AI requests are processed in the United States or the European Union, and are not used to train models.";

/** The flags of the owner's brief: all of them are OFF in production. */
const FLAGS: readonly string[] = [
  "ai.oauth",
  "ai.connectors.staff",
  "ai.tools.generated",
  "ai.mcp.server",
  "ai.mcp.apps",
  "ai.channels.whatsapp",
  "ai.channels.telegram",
  "ai.channels.email",
  "ai.channels.apple",
  "ai.morningBrief",
  "ai.policies",
  "ai.publicHelp",
];

/** The text of one line of a row: from its label to the next line label. */
function lineText(body: string, label: string): string {
  const i = body.indexOf(`- ${label}`);
  expect(i, label).toBeGreaterThanOrEqual(0);
  const rest = body.slice(i + label.length + 2);
  const next = rest.search(/\n- \*\*/);
  return (next < 0 ? rest : rest.slice(0, next)).replace(/\s+/g, " ").trim();
}

/** The body of one row: from its `## Rn.` heading to the next `## ` heading. */
function rowBody(id: string): string {
  const start = doc.search(new RegExp(`^## \\d+\\. ${id}\\. `, "m"));
  expect(start, `heading of ${id}`).toBeGreaterThanOrEqual(0);
  const rest = doc.slice(start + 3);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** The body of a row added on 2 Dec: from its `## 13a. R10.` heading to the next `## ` heading. */
function addedRowBody(id: string): string {
  const start = doc.search(new RegExp(`^## \\d+[a-z]\\. ${id}\\. `, "m"));
  expect(start, `heading of ${id}`).toBeGreaterThanOrEqual(0);
  const rest = doc.slice(start + 3);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

describe("the AI surface DPIA addendum", () => {
  it("is a draft: only the owner's 2 Dec approval is recorded, never ticked off", () => {
    expect(doc).toContain(
      "**Draft for counsel review. Not legal advice. Signed by the owner, 2 Dec 2026 (FIG-88). Counsel confirms after launch.",
    );
    expect(doc).toContain(
      "Signed by the owner on 2 Dec 2026 (FIG-88). The other rows are filled by the people named.",
    );
    const signOff = doc.slice(doc.indexOf("## 18. Sign-off"));
    const rows = signOff
      .split("\n")
      .filter((l) => l.startsWith("|") && !l.startsWith("| ---"))
      .map((l) =>
        l
          .split("|")
          .slice(1, -1)
          .map((c) => c.trim()),
      );
    const filled = rows.filter(
      (cells) =>
        // the header rows start with a word; a sign-off row without a result, date or signature is open
        cells.length === 6 && cells[0] !== "Role" && cells.slice(2).some((c) => c !== ""),
    );
    // the owner approved section 18 directly on 2 Dec 2026 (FIG-88); every other row stays open
    expect(filled).toEqual([
      [
        "Owner (signs before launch)",
        "",
        "Approved",
        "",
        "2 Dec 2026",
        "Signed by the owner, 2 Dec 2026 (FIG-88).",
      ],
    ]);
    expect(doc).not.toMatch(/\[x\]/i);
    expect(doc).not.toMatch(/\bsigned off\b/i);
  });

  it("has a section for every row of the issue, in order", () => {
    const found = [...doc.matchAll(/^## \d+\. (R\d)\. /gm)].map((m) => m[1]);
    expect(found).toEqual([...ROWS]);
    // staff connectors + OAuth registry, generated tools, each channel, the brief, transcripts
    expect(rowBody("R1")).toContain("Staff connectors");
    expect(rowBody("R2")).toContain("OAuth client registry");
    expect(rowBody("R3")).toContain("Generated tools");
    expect(rowBody("R4")).toContain("WhatsApp");
    expect(rowBody("R5")).toContain("Telegram");
    expect(rowBody("R6")).toContain("Apple Messages for Business");
    expect(rowBody("R7")).toContain("Email");
    expect(rowBody("R8")).toContain("morning brief");
    expect(rowBody("R9")).toContain("transcripts");
  });

  it.each(ROWS)("%s names what is sent, to whom, for how long and the control in code", (id) => {
    const body = rowBody(id);
    let at = -1;
    for (const line of LINES) {
      const i = body.indexOf(`- ${line}`);
      expect(i, `${id} ${line}`).toBeGreaterThan(at);
      at = i;
      // the line says something: more than the label
      expect(lineText(body, line).length, `${id} ${line} is not empty`).toBeGreaterThan(20);
    }
  });

  it.each([...ROWS, ...ADDED_ROWS])("%s carries the 2 Dec lines", (id) => {
    const body = ROWS.includes(id) ? rowBody(id) : addedRowBody(id);
    for (const line of [...LINES, ...LINES_2DEC]) {
      expect(body, `${id} ${line}`).toContain(`- ${line}`);
      expect(lineText(body, line).length, `${id} ${line} is not empty`).toBeGreaterThan(10);
    }
  });

  it("adds the in-app Assistant and the other channels in the code", () => {
    expect(addedRowBody("R10")).toContain("in-app Assistant");
    for (const c of ["widget", "public help chat", "Help Centre Assistant"])
      expect(addedRowBody("R11"), c).toContain(c);
  });

  it("states where AI runs in the settled sentence", () => {
    expect(doc.replace(/\s+/g, " ")).toContain(WHERE_AI_RUNS);
    const s = doc.slice(doc.indexOf("## 14. Transfers"), doc.indexOf("## 15. Risks"));
    expect(s.replace(/\s+/g, " ")).toContain(WHERE_AI_RUNS);
  });

  it.each(ROWS)("%s says how long, with a number or a never", (id) => {
    const text = lineText(rowBody(id), "**For how long:**");
    expect(text).toMatch(/\d|never|not kept|until/i);
  });

  it.each(ROWS)("%s names the issues that build it, in the 2714 to 2762 range", (id) => {
    const body = rowBody(id);
    const issues = [...body.matchAll(/ACA-(\d+)/g)].map((m) => Number(m[1]));
    expect(issues.length, id).toBeGreaterThan(0);
    // the build issues, plus the records the text builds on (provider terms, notice pack, earlier addendum, region text)
    for (const n of issues) {
      const ok = (n >= 2713 && n <= 2762) || [1088, 1444, 2253, 2623].includes(n);
      expect(ok, `${id} ACA-${n}`).toBe(true);
    }
  });

  it("every flag is named, off in production, and out of every all-on list", () => {
    for (const f of FLAGS) expect(doc, f).toContain(`\`${f}\``);
    expect(doc).toContain(
      "Every flag in this addendum is OFF in production and out of every all-on list",
    );
    for (const id of ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"]) {
      expect(lineText(rowBody(id), "**Flag:**"), id).toMatch(/OFF in production/);
    }
    // no row switches anything on for production
    expect(doc).not.toMatch(/\b(?:is|are|stays?|turned|switched) on in production\b/i);
  });

  it("ties the numbers to the code", () => {
    expect(AI_CONNECTOR_GRANT_DAYS).toBe(90);
    expect(RETENTION_WINDOWS["retention.ai.workingCopyDays"].default).toBe(90);
    expect(RETENTION_WINDOWS["retention.connectors.purgeDays"].default).toBe(30);
    const r9 = rowBody("R9");
    expect(r9).toContain("**90 days**");
    expect(r9).toContain("`retention.ai.workingCopyDays`");
    const b = RETENTION_WINDOWS["retention.ai.workingCopyDays"];
    expect(r9).toContain(`bounds ${b.min} to ${b.max}`);
    const r1 = rowBody("R1");
    expect(r1).toContain("90 days");
    expect(r1).toContain("kept 30 days");
    for (const s of AI_CONNECTOR_SCOPES) expect(r1, s).toContain(`\`${s}\``);
    // the plan's limits (ACA-2746): 60 a minute, 2,000 a day, 50 rows a page
    expect(doc).toContain("60 calls a minute and 2,000 a day");
    expect(doc).toContain("50 rows");
  });

  it("names the controls the threat register holds, and they exist", async () => {
    const cited = [
      "guardModelFacts",
      "toolsForSources",
      "toolRowRefusal",
      "minimiseChildren",
      "contactDetailsIn",
      "rateVerdict",
      "effectiveRateLimits",
      "approvalSourceAccepted",
      "linkedSender",
      "replayVerdict",
      "verifyHmacSha256",
      "secretTokenMatches",
      "audienceMatches",
      "redirectUriAllowed",
      "noTokenPassthrough",
      "tenantArgumentPaths",
      "undeclaredArguments",
      "grantAcademyMatches",
    ];
    const registered = new Map<string, string>();
    for (const t of THREATS) for (const c of t.controls) registered.set(c.export, c.module);
    for (const name of cited) {
      expect(doc, name).toContain(`\`${name}\``);
      const module = registered.get(name);
      expect(module, `${name} is in the threat register`).toBeDefined();
      if (module === undefined) continue;
      const mod: Record<string, unknown> = await import(resolve(assistant, `${module}.ts`));
      expect(Object.keys(mod), `${module}#${name}`).toContain(name);
    }
  });

  it("every file it cites exists", () => {
    const tokens = [...doc.matchAll(/`([^`\s]+)`/g)].map((m) => m[1] ?? "");
    const paths = tokens.filter(
      (t) => /^(docs|services|packages|apps)\//.test(t) || /\.(ts|json)$/.test(t),
    );
    expect(paths.length).toBeGreaterThan(30);
    const missing = paths.filter((raw) => {
      const p = raw.replace(/:\d+(-\d+)?$/, "");
      const candidates = [
        resolve(root, p),
        resolve(assistant, p),
        resolve(assistant, "security", p),
      ];
      return !candidates.some((c) => existsSync(c));
    });
    expect(missing).toEqual([]);
  });

  it("lists the channel providers as sub-processors to add, and what stays in Doha", () => {
    const s = doc.slice(doc.indexOf("## 14. Transfers"), doc.indexOf("## 15. Risks"));
    for (const who of ["Meta", "Telegram", "Apple", "email provider"])
      expect(s, who).toContain(who);
    expect(s).toContain("Storage does not move");
    expect(s).toContain("Doha");
  });

  it("builds on the 25 Nov addendum and legal v2.2, and never relaxes a safety line", () => {
    expect(doc).toContain(
      "apps/academorix/docs/src/internal/policies/dpia-ai-us-inference-addendum-2026-11-25.md",
    );
    expect(doc).toContain("apps/academorix/docs/src/internal/policies/legal/v2.2/");
    expect(doc).toContain("L3 and L4 actions are never tools");
    expect(doc).toContain("The model never approves");
    expect(doc).toContain("Names are not redacted");
  });

  it("names no secret value and no personal detail", () => {
    expect(doc).not.toMatch(/(?:sk|xox[bp]|ghp|AKIA)[-_A-Za-z0-9]{10,}/);
    expect(doc).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  });
});
