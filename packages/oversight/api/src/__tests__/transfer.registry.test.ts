import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  defaultTransport,
  registerObjectStore,
  type ObjectRequest,
  type ObjectResponse,
} from "../core/transfer";

/*
 * `transfer.ts` is in the production graph; the fixture's object store is not. The module names no
 * fixture scheme (a production build holds none, `check-no-fixtures --dist`), and an in-memory store
 * registers itself under the origin of its URLs.
 */
describe("transfer: registered object stores", () => {
  it("holds no fixture scheme in its source", () => {
    const source = readFileSync(new URL("../core/transfer.ts", import.meta.url), "utf8");
    expect(source).not.toContain("fixture-object");
  });

  it("serves a URL of a registered origin from that store", async () => {
    const seen: ObjectRequest[] = [];
    const answer: ObjectResponse = { status: 200, headers: { get: () => null } };
    registerObjectStore("test-object://store-x", {
      request: async (req) => {
        seen.push(req);
        return answer;
      },
    });
    const res = await defaultTransport.request({
      method: "GET",
      url: "test-object://store-x/file/abc?exp=1",
      headers: {},
    });
    expect(res).toBe(answer);
    expect(seen).toHaveLength(1);
  });

  it("does not serve another origin from it", async () => {
    // No store owns `store-y`, so the call goes to the network path, which fails for a scheme it cannot fetch.
    await expect(
      defaultTransport.request({
        method: "GET",
        url: "test-object://store-y/file/abc",
        headers: {},
      }),
    ).rejects.toBeDefined();
  });
});
