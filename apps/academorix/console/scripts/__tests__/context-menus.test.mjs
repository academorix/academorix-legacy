#!/usr/bin/env node
/* Backlog 3D.17: People 360 headers offer the ••• actions on right-click / long-press. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { person360ContextActions } from "../../src/components/dashboard/people/person-360-menu.ts";

const Icon = () => null;

test("header context menu mirrors the ••• list, minus blocked actions", () => {
  const out = person360ContextActions([
    { id: "edit", label: "Edit", icon: Icon },
    { id: "suspend", label: "Suspend…", icon: Icon, blockedReason: "Has open invoices" },
    { id: "archive", label: "Archive…", icon: Icon, danger: true },
  ]);
  assert.deepEqual(
    out.map((a) => [a.id, a.label, a.tone]),
    [
      ["edit", "Edit", undefined],
      ["archive", "Archive…", "danger"],
    ],
  );
  assert.equal(out[0].icon.type, Icon);
  assert.equal(out[0].icon.props["aria-hidden"], true);
});

test("an empty action list yields no menu items", () => {
  assert.deepEqual(person360ContextActions([]), []);
});

test("People 360 and the document list are wired to the ContextMenu primitive", () => {
  const read = (p) => readFileSync(new URL(`../../src/components/${p}`, import.meta.url), "utf8");
  const shell = read("dashboard/people/person-360.tsx");
  assert.match(shell, /<ContextMenu getMenu=\{headerMenu\}>/);
  assert.match(shell, /person360ContextActions\(menu\.actions\)/);
  for (const p of [
    "dashboard/athletes/athlete-profile.tsx",
    "dashboard/athletes/guardian-360.tsx",
    "dashboard/staff/staff-profile.tsx",
  ])
    // An inline list (`menu={{`) or the action system's record menu (R1-53: `recordMenu={…}`, whose
    // `context` the header's ContextMenu reads, asserted below).
    assert.match(read(p), /\bmenu=\{\{|\brecordMenu=\{/, `${p} hands Person360 its action list`);
  assert.match(shell, /recordMenu\s*\?\s*recordMenu\.context/);
  const docs = read("dashboard/athletes/profile-documents.tsx");
  assert.match(docs, /<ContextMenu getMenu=\{documentMenu\}>/);
  assert.match(docs, /data-document-id=\{d\.id\}/);
  // The ••• menu and the right-click menu read the same list.
  assert.match(docs, /\.\.\.moreActions\(d\)/);
  assert.match(docs, /more\.map\(/);
});
