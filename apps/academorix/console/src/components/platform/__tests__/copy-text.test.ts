import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { copyText } from "../copy-text";

/* ACA-2155: Settings copies the workspace address, slug and ID. */

describe("copyText", () => {
  it("writes the exact value to the clipboard", async () => {
    const written: string[] = [];
    const ok = await copyText("ten_01JEXAMPLE", {
      writeText: async (v: string) => {
        written.push(v);
      },
    });
    assert.equal(ok, true);
    assert.deepEqual(written, ["ten_01JEXAMPLE"]);
  });

  it("is false when the browser refuses or has no clipboard", async () => {
    assert.equal(
      await copyText("elite", {
        writeText: async () => {
          throw new Error("NotAllowedError");
        },
      }),
      false,
    );
    assert.equal(await copyText("elite", undefined), false);
  });
});
