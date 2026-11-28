/*
 * Whose Stripe account Settings → Payments shows (ACA-2645). The connected account belongs to the
 * academy in the session (`GET /commerce/admin/connect`, one account per academy: two academies of
 * one organisation each hold their own), so switching the academy in the header switches the account
 * the page reads. A branch or an organisation inside the academy has no account of its own: at such a
 * scope the page names the academy whose account takes its payments. Kept free of runtime imports so
 * a node test loads it directly; nothing here reads or shows an account id.
 */

export interface PaymentsAccountInput {
  /** The academy's name (the session's tenant). */
  academy: string;
  /** The header's active node (a branch, an organisation), or null at "All". */
  node: { name: string } | null;
  /** Whether the academy has a connected account (`ConnectStatus.connected`). */
  connected: boolean;
}

export type PaymentsAccountLine =
  | { key: "console.pay.account.ofAcademy"; values: { academy: string } }
  | { key: "console.pay.account.ofAcademyAtNode"; values: { academy: string; name: string } }
  | { key: "console.pay.account.noneYet"; values: { academy: string } }
  | { key: "console.pay.account.noneYetAtNode"; values: { academy: string; name: string } };

/** The line under "Stripe account": whose account it is, and for which scope; or that there is none. */
export function paymentsAccountLine(input: PaymentsAccountInput): PaymentsAccountLine {
  const { academy, node, connected } = input;
  if (!connected)
    return node
      ? { key: "console.pay.account.noneYetAtNode", values: { academy, name: node.name } }
      : { key: "console.pay.account.noneYet", values: { academy } };
  return node
    ? { key: "console.pay.account.ofAcademyAtNode", values: { academy, name: node.name } }
    : { key: "console.pay.account.ofAcademy", values: { academy } };
}
