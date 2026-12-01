/**
 * ACA-1547: every `retention.*` seed (`RETENTION_WINDOWS`, @academorix/domain) equals the number
 * Academorix has already published. Each window is pinned to a sentence that states the number
 * literally in a published or policy text (the legal pages, the AI pages, the policies, the PII
 * tables), and to its row in apps/academorix/help/src/internal/policies/retention-windows.md. Changing a default is an owner and
 * legal decision: this test fails until the published text changes with it.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { RETENTION_WINDOW_KEYS, RETENTION_WINDOWS } = await import("@academorix/domain");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8");

const PUBLISHED = {
  "retention.account.deletionGraceDays": [
    // The delete-account page; its translations are keyed by the English sentence.
    {
      days: 30,
      file: "apps/academorix/landing/src/constants/marketing/content/ar/legal.constant.ts",
      sentence: "We erase your account data 30 days later.",
    },
    {
      days: 30,
      file: "apps/academorix/landing/src/constants/marketing/content/ru/legal.constant.ts",
      sentence: "We erase your account data 30 days later.",
    },
  ],
  "retention.academy.erasureGraceDays": [
    {
      days: 30,
      file: "apps/academorix/help/src/internal/policies/tenant-erasure.md",
      sentence: "(30-day grace)",
    },
    {
      days: 30,
      file: "apps/academorix/help/src/internal/policies/ai-retention.md",
      sentence: "after the 30-day grace",
    },
  ],
  "retention.ai.workingCopyDays": [
    {
      days: 90,
      file: "apps/academorix/landing/src/constants/marketing/content/docs/land/ai.constant.ts",
      sentence: "Drafts are kept for 90 days, then deleted",
    },
    {
      days: 90,
      file: "apps/academorix/landing/src/constants/marketing/content/docs/land/ai.constant.ts",
      sentence: "Saved conversations are kept for 90 days",
    },
    {
      days: 90,
      file: "apps/academorix/help/src/internal/policies/ai-retention.md",
      sentence: "| Drafts | 90 days from creation |",
    },
  ],
  "retention.connectors.purgeDays": [
    {
      days: 30,
      file: "services/academorix/insights/assistant/AGENTS.md",
      sentence: "purged 30 days after expiry or revocation",
    },
  ],
  "retention.stories.days": [
    {
      days: 90,
      file: "services/academorix/insights/assistant/AGENTS.md",
      sentence: "purged 90 days after creation",
    },
  ],
  "retention.ocr.fieldDays": [
    {
      days: 30,
      file: "apps/academorix/help/src/internal/adr/0024-ocr-document-processing.md",
      sentence: "until the job is confirmed / discarded / expired + 30 days, then purged",
    },
  ],
  "retention.verification.evidenceDays": [
    {
      days: 30,
      file: "apps/academorix/help/src/internal/policies/retention-windows.md",
      sentence: "| `retention.verification.evidenceDays` | 30 |",
    },
  ],
  "retention.leads.days": [
    {
      days: 30,
      file: "apps/academorix/help/src/internal/runbooks/ops-integrations-uae.md",
      sentence: "A lead waits at most 30 days in `crm_leads`",
    },
  ],
};

test("every retention window has a published source", () => {
  assert.deepEqual(Object.keys(PUBLISHED).sort(), [...RETENTION_WINDOW_KEYS].sort());
});

for (const key of RETENTION_WINDOW_KEYS) {
  for (const p of PUBLISHED[key])
    test(`${key}: ${p.days} days, as ${p.file} states`, () => {
      assert.equal(RETENTION_WINDOWS[key].default, p.days);
      assert.ok(read(p.file).includes(p.sentence), `${p.file}: ${p.sentence}`);
    });

  test(`${key}: the default in apps/academorix/help/src/internal/policies/retention-windows.md`, () => {
    const row = `| \`${key}\` | ${RETENTION_WINDOWS[key].default} |`;
    assert.ok(
      read("apps/academorix/help/src/internal/policies/retention-windows.md").includes(row),
      row,
    );
  });
}

test("the policy says a change is an owner and legal decision", () => {
  assert.ok(
    read("apps/academorix/help/src/internal/policies/retention-windows.md").includes(
      "Changing a value is an owner and legal decision",
    ),
  );
});
