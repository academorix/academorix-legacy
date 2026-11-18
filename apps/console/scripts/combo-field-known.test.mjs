import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/refs and react/set-state-in-effect in ComboField (every console picker). The options seen
 * so far were kept in a ref written while rendering, and the picked label was copied into the
 * query by an effect. The options are now state, grown during render, and the label follows during
 * render too. Two rules keep it safe:
 *  - an option is added only when its id is new, never when the object is new, so a caller that
 *    rebuilds its options on every render cannot make the field render forever;
 *  - the current options are looked up first, the remembered ones only for ids a later search no
 *    longer returns, so a changed label still shows at once.
 */
const src = readFileSync(
  new URL("../src/components/dashboard/pickers/combo-field.tsx", import.meta.url),
  "utf8",
);

test("the known options are state, never a ref written while rendering", () => {
  assert.doesNotMatch(src, /known\.current/);
  assert.match(src, /const \[known, setKnown\] = useState</);
});

test("an option is remembered by id and label, never by object, so rebuilt options never loop", () => {
  // Check 012231 note 1: the last label seen is kept for a picked value a later search drops.
  assert.match(
    src,
    /const unseen = options\.filter\(\(o\) => known\.get\(o\.id\)\?\.label !== o\.label\);/,
  );
  assert.match(src, /if \(unseen\.length > 0\) setKnown\(/);
});

test("the current options win over the remembered ones", () => {
  assert.match(
    src,
    /const lookup = \(id: string\) => options\.find\(\(o\) => o\.id === id\) \?\? known\.get\(id\);/,
  );
});

test("the picked label reaches the query while rendering, and only when it changes", () => {
  assert.match(src, /const \[seenLabel, setSeenLabel\] = useState\(singleLabel\);/);
  assert.match(
    src,
    /if \(seenLabel !== singleLabel\) \{[^}]*if \(!props\.multiple\) setQuery\(singleLabel\);/,
  );
  assert.doesNotMatch(src, /useEffect\(/);
});
