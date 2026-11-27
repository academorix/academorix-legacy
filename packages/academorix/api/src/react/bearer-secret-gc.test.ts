/**
 * Writes whose answer is a bearer secret (a pay link URL, an issued wallet pass) keep no settled
 * answer in the mutation cache once nothing watches it: cache time zero (ACA-748, M10 / MV3).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), file), "utf8");

describe("bearer-secret writes use gcTime 0 (ACA-748)", () => {
  const commerce = read("commerce.tsx");

  it.each(["createInvoicePaymentLink", "createMyInvoicePayLink"])("%s", (method) => {
    expect(commerce).toContain(`useCommerceWrite("${method}", { gcTime: 0 })`);
  });

  it("the commerce write hook passes gcTime through to useMutation", () => {
    const hook = commerce.slice(commerce.indexOf("function useCommerceWrite"));
    expect(hook.slice(0, 1200)).toContain("gcTime: opts.gcTime");
  });

  it("issuing a wallet pass", () => {
    const wallet = read("wallet-passes.tsx");
    const hook = wallet.slice(wallet.indexOf("export function useIssueWalletPass"));
    expect(hook.slice(0, 400)).toContain("gcTime: 0");
    expect(wallet).not.toContain("useIssueWalletPassMutation as useIssueWalletPass");
  });
});
