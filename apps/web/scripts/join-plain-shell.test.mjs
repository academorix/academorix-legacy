/**
 * Owner item 22 (WEB-T38, on hold until the owner's yes): the token pages (join and document signing,
 * the magic link, the share page) are drawn in the plain public shell like pay: the logo, the language
 * menu and the footer only, the announcement bar, the header menus, the phone menu and the help chat out
 * of the way. The page says so with the `PlainShell` marker (components/land/shell/plain-shell.tsx).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");

test("the token pages are drawn in the plain public shell, like pay (owner item 22)", () => {
  for (const f of [
    ["components", "join", "join-route.tsx"],
    ["components", "auth", "magic-link-route.tsx"],
    ["components", "share", "share-route.tsx"],
    ["components", "pay", "pay-route.tsx"],
  ]) {
    const src = read(...f);
    assert.match(
      src,
      /import \{ PlainShell \} from "@\/components\/land\/shell\/plain-shell";/,
      f.join("/"),
    );
    assert.match(src, /<PlainShell \/>/, `${f.join("/")} renders the marker`);
  }
});
