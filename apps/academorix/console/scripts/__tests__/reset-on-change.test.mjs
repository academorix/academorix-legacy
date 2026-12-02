import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/set-state-in-effect: these screens reset a draft (or a page, a selection, a sheet) in an
 * effect when a value changed, which drew one render with the stale draft and then a second one.
 * They now compare with the value they last saw and reset while rendering, so the first render after
 * the change already shows the reset state. Same behaviour, one render fewer.
 */
// "@ui/..." is a file of @academorix/web-ui (a moved part), anything else is under the console's components.
const read = (p) =>
  readFileSync(
    new URL(
      p.startsWith("@ui/")
        ? `../../../../../packages/platform/web-ui/src/core/${p.slice(4)}`
        : `../../src/components/${p}`,
      import.meta.url,
    ),
    "utf8",
  );

const CASES = [
  ["dashboard/notifications/settings-page.tsx", "initial", "setDraft(initial)"],
  ["dashboard/marketing/settings-view.tsx", "initial", "setD(initial)"],
  ["dashboard/settings/kit.tsx", "key", "setDraft({})"],
  ["dashboard/settings/policies-page.tsx", "saved", "setText(saved)"],
  ["dashboard/athletes-view.tsx", "baseKey", "setSelected(new Map())"],
  ["dashboard/athletes-view.tsx", "baseKey", "setPageIndex(0)"],
  ["studio/lineup-builder.tsx", "lineup.version", "setVersion((v) => Math.max(v, lineup.version))"],
  ["studio/plan-builder.tsx", "plan.version", "setVersion((v) => Math.max(v, plan.version))"],
  ["dashboard/shell.tsx", "pathname", "setSheetOpen(false)"],
  ["dashboard/schedule/attendance-register-drawer.tsx", "sheet.data", "setMarks(loaded)"],
  ["dashboard/registers/session-register.tsx", "sheet.data", "setMarks(loaded)"],
  ["dashboard/settings/connectors/sms-page.tsx", "savedKey", "setSender("],
  ["dashboard/settings/structure-builder.tsx", "baseline", "setEnabled(baseline.enabled)"],
  ["dashboard/crud/decision-dialog.tsx", "isOpen", 'setText("")'],
  ["dashboard/drawer/overlay-sheet.tsx", "isOpen", "setSnap(1)"],
  ["dashboard/schedule/attendance-correction.tsx", "target", "setNext(null)"],
];

/** Guarded resets that converge in one extra pass (the guard is false after the set). */
const GUARDED = [
  // The last rows / session stay on screen while the next loads or the sheet animates out (state, not a ref).
  [
    "dashboard/crud/use-resource.ts",
    "if (list.data && list.data !== lastRows) setLastRows(list.data);",
  ],
  [
    "dashboard/schedule/session-drawer.tsx",
    "if (session && session !== lastSession) setLastSession(session);",
  ],
  ["@ui/overlays/phone-sheet.tsx", "if (isOpen) setSnap(start);"],
  ["dashboard/footbar/team-load-view.tsx", "if (!teamId && options[0]) setTeamId(options[0].id);"],
  ["dashboard/settings/forms/forms-page.tsx", "if (!doc && source) setDoc(source);"],
  [
    "dashboard/settings/structure-builder.tsx",
    "if (type !== firstType && !typeChoices.some((l) => l.key === type)) setType(firstType);",
  ],
];

for (const [file, line] of GUARDED)
  test(`${file}: a guarded reset while rendering, not in an effect`, () => {
    const src = read(file);
    assert.ok(src.includes(line), line);
    assert.doesNotMatch(src, new RegExp(`useEffect\\(\\(\\) => \\{\\s*${esc(line)}`));
  });

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

for (const [file, value, reset] of CASES)
  test(`${file}: ${reset} when ${value} changes, while rendering`, () => {
    const src = read(file);
    // The reset sits in a block guarded by "the value I last saw is not this one".
    assert.match(src, new RegExp(`if \\([^)]*!== ${esc(value)}[^)]*\\) \\{[^}]*${esc(reset)}`));
    // No effect resets it any more.
    assert.doesNotMatch(src, new RegExp(`useEffect\\(\\(\\) => ${esc(reset)}`));
  });

/*
 * Check 214640 (BLOCK): where the form state starts empty instead of from the data, the "seen" state
 * must start empty too. If it starts as the data, data already in the query cache (a register reopened
 * within five minutes) is never loaded: the marks open blank and Save sends them. The effect this
 * replaced ran on mount; a seen state that starts empty does the same on the first render with data.
 */
const LOADS_CACHED = [
  ["dashboard/registers/session-register.tsx", "seenSheet", "undefined"],
  ["dashboard/schedule/attendance-register-drawer.tsx", "seenSheet", "undefined"],
  ["dashboard/settings/structure-builder.tsx", "seenBaseline", "null"],
];

for (const [file, seen, empty] of LOADS_CACHED)
  test(`${file}: ${seen} starts empty, so cached data still loads the form`, () => {
    const src = read(file);
    assert.match(src, new RegExp(`const \\[${seen}, \\w+\\] = useState<[^>]+>\\(${empty}\\);`));
  });

/** Where the seen state starts as the data, the form state must start from that same data. */
const SEEDED = [
  ["dashboard/notifications/settings-page.tsx", "useState(initial)", "useState<Draft>(initial)"],
  ["dashboard/marketing/settings-view.tsx", "useState(initial)", "useState<Draft>(initial)"],
  ["dashboard/settings/policies-page.tsx", "useState(saved)", "useState(saved)"],
  [
    "studio/lineup-builder.tsx",
    "useState(lineup.version)",
    "setVersion] = useState(lineup.version)",
  ],
  ["studio/plan-builder.tsx", "useState(plan.version)", "setVersion] = useState(plan.version)"],
];

for (const [file, seenInit, formInit] of SEEDED)
  test(`${file}: the seen state and the form start from the same value`, () => {
    const src = read(file);
    assert.ok(src.includes(seenInit), seenInit);
    assert.ok(src.includes(formInit), formInit);
  });

test("hold-to-confirm clears the typed name and the hold on each opening, while rendering", () => {
  const src = read("platform/actions/hold-confirm-dialog.tsx");
  assert.match(
    src,
    /if \(wasOpen !== isOpen\) \{[^}]*if \(isOpen\) \{\s*setTyped\(""\);\s*setFraction\(0\);/,
  );
  // Its state starts clean as well, so a dialog mounted open needs no reset.
  assert.ok(src.includes('const [typed, setTyped] = useState("");'));
  assert.ok(src.includes("const [fraction, setFraction] = useState(0);"));
  // The ref is reset in the effect, never while rendering.
  assert.match(src, /useEffect\(\(\) => \{\s*if \(isOpen\) fired\.current = false;/);
});

test("the shell closes its sheet when the window grows wide, not when it narrows", () => {
  const src = read("dashboard/shell.tsx");
  assert.match(src, /if \(seenPath !== pathname \|\| wide\) setSheetOpen\(false\);/);
});
