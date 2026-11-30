import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { dropPayLinkMutations } from "../pay-link-cache.function";

const URL_A = "https://pay.example/p/secret-a";
const URL_B = "https://pay.example/p/secret-b";

async function mint(client: QueryClient, url: string) {
  const o = new MutationObserver(client, { mutationFn: async () => ({ url, expiresAt: "x" }) });
  await o.mutate();
  return o;
}

describe("pay link cache (M10: the bearer URL does not stay in the mutation cache)", () => {
  it("removes the settled mutation that holds the link, and only that one", async () => {
    const client = new QueryClient();
    await mint(client, URL_A);
    await mint(client, URL_B);
    const cache = client.getMutationCache();
    expect(cache.getAll()).toHaveLength(2);
    expect(dropPayLinkMutations(cache, URL_A)).toBe(1);
    const left = cache.getAll().map((m) => (m.state.data as { url: string }).url);
    expect(left).toEqual([URL_B]);
  });

  it("does nothing without a link", async () => {
    const client = new QueryClient();
    await mint(client, URL_A);
    expect(dropPayLinkMutations(client.getMutationCache(), null)).toBe(0);
    expect(client.getMutationCache().getAll()).toHaveLength(1);
  });

  it("the panel drops the link on Hide and when it leaves", () => {
    const src = readFileSync(
      resolve(__dirname, "..", "..", "components", "front-desk", "desk-pay-link.tsx"),
      "utf8",
    );
    // Hide: drop from the cache, clear the state, reset the mutation.
    expect(src).toMatch(
      /const hide = \(\) => \{[\s\S]*dropPayLinkMutations\(mutations, link\?\.url \?\? null\);[\s\S]*setLink\(null\);[\s\S]*reset\(\);/,
    );
    // Unmount (the sheet closes): the effect cleanup drops it and resets.
    expect(src).toMatch(
      /useEffect\(\s*\(\) => \(\) => \{\s*dropPayLinkMutations\(mutations, heldUrl\.current\);\s*reset\(\);/,
    );
  });
});
