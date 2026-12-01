#!/usr/bin/env node
/*
 * Wave 16, the console's website leftovers, pinned from the sources: the staff 18+ declaration,
 * the connect approval page's region and name opt-in, the former member's domain line, the rail
 * flyout that logs no PressResponder warning, and kind tags on the 4 px role. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");

test("the Coaches section asks the 18+ declaration before any staff can be chosen, and the server records it", () => {
  const s = read("components/website/live-items.tsx");
  assert.match(s, /function AdultDeclaration\(/);
  // Empty section: unconfirmed; a section that already shows staff, or a recorded confirmation, starts ticked.
  assert.match(s, /declarationStartsTicked\(declaration\.data, staffShown\)/);
  assert.match(s, /locked=\{!confirmed\}/);
  assert.match(s, /isDisabled=\{locked \|\| busy/);
  assert.match(s, /console\.website\.coaches\.adult\.rule/);
  // Ticking calls the mutation (no words sent); the line says who and when from the server.
  assert.match(s, /useConfirmStaffDeclaration\(\)/);
  assert.match(s, /confirm\.mutate\(undefined/);
  assert.match(s, /console\.website\.coaches\.adult\.byOn/);
  assert.match(s, /formatDate\(at\)/);
});

test("the approval page shows the region and sends the name only when it is ticked", () => {
  const s = read("components/website/widgets/connect-page.tsx");
  assert.match(s, /useState\(false\);[\s\S]{0,40}const host/, "the name opt-in starts unchecked");
  assert.match(s, /showApproverName: showName/);
  assert.match(s, /preview\.requestRegion/);
  assert.match(s, /connect\.ask\.regionUnknown/);
  // The ask is unauthenticated: the page names the shop's host and when it asked (ACA-2451).
  assert.match(
    s,
    /connect\.ask\.asked", \{\s*shop: host,\s*date: formatDateTime\(preview\.requestedAt\)/,
  );
  // ACA-183: Allow is the generated write, re-exported under the name the page imports; what it
  // takes is the client contract's input, where the name opt-in is optional (off unless ticked).
  const api = (p) =>
    readFileSync(
      new URL(`../../../../../packages/academorix/api/src/${p}`, import.meta.url),
      "utf8",
    );
  assert.match(
    api("core/react/website-revamp.tsx"),
    /export \{[^}]*\buseApproveWidgetConnectMutation as useApproveWidgetConnect\b[^}]*\} from "\.\.\/generated\/hooks\/website-revamp";/,
  );
  assert.match(
    api("core/generated/hooks/website-revamp.ts"),
    /export const useApproveWidgetConnectMutation = \(options\?: EndpointMutationOptions\) =>\s*useEndpointMutation\(E\.approveWidgetConnect, \(api, input: In<"approveWidgetConnect">\) => api\.approveWidgetConnect\(input\), options\);/,
  );
  assert.match(
    api("site-revamp.ts"),
    /approveWidgetConnect\(\s*input: Idempotent & \{ code: string; showApproverName\?: boolean \},/,
  );
});

test("a domain added by an erased member says 'a former member' in both lists", () => {
  assert.match(
    read("components/dashboard/settings/domains-card.tsx"),
    /addedByFormerMember === true[\s\S]{0,200}domains\.addedByFormer/,
  );
  assert.match(
    read("components/website/hub-domain.tsx"),
    /addedByFormerMember === true[\s\S]{0,120}step\.addedByFormer/,
  );
});

test("the rail flyout is a bare popover: HeroUI's Popover root needs a pressable child", () => {
  const s = read("components/dashboard/nav-tree.tsx");
  assert.doesNotMatch(s, /import \{ Popover \} from "@heroui\/react"/);
  assert.match(s, /import \{ Dialog, Popover \} from "react-aria-components"/);
  assert.match(s, /triggerRef=\{anchor\}/);
});

test("kind tags (app kind, news label) take the control corner, not the pill", () => {
  assert.doesNotMatch(
    read("components/website/editor-app.tsx"),
    /type-caption rounded-full bg-surface-secondary/,
  );
  assert.match(read("components/website/news-post-screen.tsx"), /rounded-control bg-accent-soft/);
});
