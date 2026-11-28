import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * ACA-1007: the Ops sign-in, link and step-up files keep their session, token and redirect logic
 * exactly as it was. Where the React lint misreads it, the exception names its reason on the line
 * instead of the code changing. These checks pin both: the reason, and the logic it guards.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const exceptions = (src: string) => [...src.matchAll(/oxlint-disable(?:-next-line)? ([^\n*]+)/g)];

test("every lint exception in the auth files names its reason", () => {
  for (const file of [
    "app.tsx",
    "screens/sign-in.tsx",
    "screens/sign-in-link.tsx",
    "components/confirm-factor.tsx",
  ]) {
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

test("the step-up passkey prompt still opens by itself only once per mount", () => {
  const src = read("components/confirm-factor.tsx");
  assert.match(src, /autoStarted\.current = true;\n\s+void confirmWithPasskey\(true\);/);
  assert.match(
    src,
    /react-hooks\/exhaustive-deps -- once per mount on purpose[^\n]*\n\s+\}, \[\]\);/,
  );
});

test("sign-in still hands passkey autofill the newest handler, and the shell clears an ended session", () => {
  assert.match(
    read("screens/sign-in.tsx"),
    /const onOutcome = useRef\(handle\);\n[^\n]*\n\s+onOutcome\.current = handle;/,
  );
  assert.match(read("app.tsx"), /wasSignedIn\.current = true;\n[^\n]*\n\s+setEnd\(null\);/);
});
