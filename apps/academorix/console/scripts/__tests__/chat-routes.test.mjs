#!/usr/bin/env node
/*
 * Sentinel for the sensitive-route list (spec 046, 6.7-6.11; src/lib/chat-routes.ts), and for
 * ACA-2838: the console carries no support chat widget (Intercom, then the self-hosted chat, are
 * gone; support runs on Zoho Desk behind our own form and API). Node runs the TS module directly,
 * with `node:test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { isSensitiveRoute } from "../../src/functions/chat-routes.function.ts";

test("medical, safeguarding and audit routes are sensitive (segment-aware)", () => {
  for (const p of [
    "/health/medical",
    "/health/medical/ath_1",
    "/health/safeguarding",
    "/health/safeguarding/case_1",
    "/health/incidents/inc_1/clearance",
    "/settings/audit",
    "/settings/audit?reveal=1",
  ])
    assert.ok(isSensitiveRoute(p), p);
  for (const p of ["/", "/people/athletes", "/health/medicalx", "/settings", "/settings/general"])
    assert.ok(!isSensitiveRoute(p), p);
});

/** Every .ts / .tsx file under `dir`, as file URLs. */
function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) return sourceFiles(url);
    return /\.tsx?$/.test(entry.name) ? [url] : [];
  });
}

const GONE = ["support-chat", "chatwoot", "chatwoot-policy"];

test("the console loads no support chat widget (ACA-2838: support runs on Zoho Desk)", () => {
  for (const gone of GONE)
    assert.ok(
      !existsSync(new URL(`../../src/functions/${gone}.function.ts`, import.meta.url)),
      gone,
    );
  // A deleted module with an importer left behind breaks tsc and the production build.
  const importsGone = new RegExp(
    `(?:from|import)\\s*\\(?\\s*["'][^"']*/(?:${GONE.join("|")})(?:\\.tsx?)?["']`,
  );
  for (const file of sourceFiles(new URL("../../src/", import.meta.url)))
    assert.doesNotMatch(readFileSync(file, "utf8"), importsGone, file.pathname);
  for (const file of [
    "../../src/components/help/help-panel.tsx",
    "../../src/components/platform/shell/top-bar.tsx",
    "../../src/components/platform/shell/console-shell-v2.tsx",
    "../../src/components/dashboard/shell.tsx",
    "../../src/components/console-session/console-session.tsx",
  ])
    assert.doesNotMatch(
      readFileSync(new URL(file, import.meta.url), "utf8"),
      /intercom|chatwoot|useSupportChat|SupportChatNotice/i,
      file,
    );
});

test("the help panel names where support runs on its support section, with no chat switch", () => {
  const panel = readFileSync(
    new URL("../../src/components/help/help-panel.tsx", import.meta.url),
    "utf8",
  );
  // Drawn through tn: a legal text the language shows in English is marked lang="en" (ACA-3020).
  const at = panel.indexOf('tn("support.chat.privacy.zohoDesk")');
  assert.ok(at > 0, "the Zoho Desk privacy line is on the panel");
  // The line is not behind a condition: the nearest JSX before it is its own <p>, not `chat?.`.
  const before = panel.slice(Math.max(0, at - 400), at);
  assert.doesNotMatch(before, /\?\s*\(\s*$|chat\?\.|&&\s*\(?\s*$/m);
  assert.match(before, /data-testid="help-support-privacy"/);
});
