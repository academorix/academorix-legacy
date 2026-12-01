import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * ACA-1007: the Ops sign-in, link and step-up files keep their session, token and redirect logic
 * exactly as it was. Where the React lint misreads it, the exception names its reason on the line
 * instead of the code changing. These checks pin both: the reason, and the logic it guards.
 */
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const exceptions = (src: string) => [...src.matchAll(/oxlint-disable(?:-next-line)? ([^\n*]+)/g)];

test("every lint exception in the auth files names its reason", () => {
  for (const file of ["app.tsx", "screens/sign-in.tsx", "screens/sign-in-link.tsx"]) {
    const found = exceptions(read(file));
    assert.ok(found.length > 0, file);
    for (const m of found) assert.match(m[1]!, / -- \S.+logic left as it is\)/, `${file}: ${m[1]}`);
  }
});

test("the sign-in link still redeems its one-time token once per opened link", () => {
  const src = read("screens/sign-in-link.tsx");
  assert.match(src, /if \(started\.current\) return;\n\s+started\.current = true;/);
  assert.match(
    src,
    /react-hooks\/exhaustive-deps -- once per opened link on purpose[^\n]*\n\s+\}, \[\]\);/,
  );
});

/*
 * The step-up passkey prompt used to open by itself once per mount. The lock-screen rule (CTO
 * 27 Nov 2026, ui.md "Lock screen": press to start) replaced that, so this pin now holds the
 * opposite: no auto-start and no lint exception left in the file. Since ACA-2707 the second step
 * is the shared `SecondFactorPanel` (`@academorix/web-ui/lock`, with "Use another way"), so the
 * pin follows it there: the passkey unlock runs only from the form's own submit (the primary
 * button's press) in passkey mode, and nothing else in the panel calls it. Since ACA-2901 the
 * choice's "Passkey" button is the other press that starts one (`pick`, from its onPress only);
 * no effect in the panel calls the flow.
 */
test("the step-up passkey prompt opens only from a press", () => {
  const src = read("components/confirm-factor/confirm-factor.tsx");
  assert.doesNotMatch(src, /autoStarted/);
  assert.doesNotMatch(src, /confirmWithPasskey\(true\)/);
  assert.doesNotMatch(src, /oxlint-disable/);
  assert.doesNotMatch(src, /\.unlock\(/);
  assert.match(src, /<SecondFactorPanel\b/);
  const panel = readFileSync(
    new URL(
      "../../../../../../packages/platform/web-ui/src/core/lock/second-factor-panel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.equal(panel.match(/\.unlock\(\)/g)?.length, 1);
  assert.match(
    panel,
    /onSubmit=\{\(e\) => \{\n\s+e\.preventDefault\(\);\n\s+if \(codePath\) flow\.submitCode\(code\);\n\s+else flow\.unlock\(\);/,
  );
  // The choice's ways start only from a press (ACA-2901): pick() is called from onPress alone.
  assert.equal(panel.match(/(?<!\.)\bpick\(way\)/g)?.length, 1);
  assert.equal(panel.match(/flow\.pick\(/g)?.length, 1);
  assert.match(panel, /onPress=\{\(\) => pick\(way\)\}/);
  assert.doesNotMatch(panel, /useEffect\(\(\) => \{[^}]*\b(unlock|pick)\(/);
  assert.doesNotMatch(panel, /oxlint-disable/);
});

test("sign-in still hands passkey autofill the newest handler, and the shell clears an ended session", () => {
  assert.match(
    read("screens/sign-in.tsx"),
    /const onOutcome = useRef\(handle\);\n[^\n]*\n\s+onOutcome\.current = handle;/,
  );
  assert.match(read("app.tsx"), /wasSignedIn\.current = true;\n[^\n]*\n\s+setEnd\(null\);/);
});
