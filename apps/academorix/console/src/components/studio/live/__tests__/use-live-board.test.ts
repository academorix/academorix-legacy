import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * A solo board editor opens with no Yjs (budget audit R6): the Live Board hook may name the
 * collaboration types, but the Yjs binding (live-board-sync.ts, the keyed codec, REMOTE) loads
 * only through import() once a session exists. A static value import here would put Yjs back on
 * every editor open.
 */
const source = readFileSync(new URL("../use-live-board.ts", import.meta.url), "utf8");
const valueImports = [...source.matchAll(/^import\s+(?!type\s)[^;]*?\sfrom\s+"([^"]+)";/gm)].map(
  (m) => m[1],
);

describe("use-live-board", () => {
  it("imports no Yjs-bearing module statically", () => {
    assert.ok(!valueImports.includes("@academorix/collaboration"));
    assert.ok(!valueImports.includes("./live-board-sync"));
    assert.ok(!valueImports.includes("yjs"));
  });

  it("loads the binding with import() when a session exists", () => {
    assert.match(source, /import\("\.\/live-board-sync"\)/);
  });
});
