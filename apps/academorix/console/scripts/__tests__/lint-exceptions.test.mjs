import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * Where the React lint misreads correct code, the exception names its reason on the line (the
 * lint order: never a blanket disable, never a rule switched off). Each one here is a ref or a
 * clock read inside a callback that only runs on a person's action, or a deliberate trigger.
 */
const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");

test("the studio's command callbacks read the latest options when picked", () => {
  const src = read("components/studio/use-studio-commands.ts");
  const reason =
    "oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering";
  // One per pushed command, each right above its push.
  assert.equal(src.split(reason).length - 1, 14);
  for (const m of src.matchAll(/\n( *)list\.push\(\{/g))
    assert.ok(src.slice(0, m.index).trimEnd().endsWith(reason), `push at ${m.index}`);
  // The mode commands are the same in every mode: the list no longer rebuilds per mode.
  assert.match(src, /\}, \[o\.toolGroups, o\.readOnly, tr\]\);/);
});

test("the actions registry rebuilds on what the palette shows, and reads defs when run", () => {
  const src = read("components/platform/actions/registry.action.tsx");
  assert.ok(src.includes("react/refs -- the callback reads the newest defs when a command runs"));
  assert.ok(src.includes("-- `signature` stands for `page`"));
  assert.ok(src.includes("-- `signature` is the trigger: a changed list declares again"));
});

test("the journey's duration is read in the completion handler", () => {
  assert.ok(
    read("components/onboarding/journey-runner.tsx").includes(
      "react/purity -- advance() runs from a step's completion handler, never while rendering",
    ),
  );
});

// ACA-1007: the console's auth files keep their session, token and redirect logic as it was; the
// React lint exceptions there name their reason, and the logic they guard is pinned here.
test("the auth files' lint exceptions name their reason and leave the logic as it was", () => {
  const auth = [
    "components/dashboard/refine/refine-provider.tsx",
    "components/auth/auth-frame.tsx",
    "components/auth/google-one-tap.ts",
    "components/signup/turnstile-field.tsx",
    "routes/auth-status.tsx",
    "routes/me-security.tsx",
  ];
  for (const file of auth) {
    const found = [...read(file).matchAll(/oxlint-disable(?:-next-line)? ([^\n*]+)/g)];
    assert.ok(found.length > 0, file);
    for (const m of found) assert.match(m[1], / -- \S.+logic left as it is\)/, `${file}: ${m[1]}`);
  }

  const refine = read("components/dashboard/refine/refine-provider.tsx");
  // The providers are made once per client and read the live session through the ref.
  assert.match(refine, /\n\s+live\.current = session;\n/);
  assert.match(refine, /auth: createAuthProvider\(\(\) => live\.current\),/);
  assert.match(refine, /access: createAccessControlProvider\(\(\) => live\.current\.me\),/);
  assert.match(refine, /\n\s+\[api\],\n\s+\);/);
  // A role change still drops the cached can() answers.
  assert.match(refine, /\n\s+\}, \[qc, role\]\);/);

  assert.match(read("components/auth/google-one-tap.ts"), /\n\s+cb\.current = onCredential;\n/);
  assert.match(
    read("routes/auth-status.tsx"),
    /if \(safeNext\(back\) !== back\) return setFailed\(true\);/,
  );
  assert.match(
    read("components/signup/turnstile-field.tsx"),
    /\}, \[mode, action, locale, attempt\]\);/,
  );
});
