/**
 * The "Sales & billing" section (settings audit §5.2): framework pages rendered together on
 * `/settings/sales-billing`. `groups` narrows a shared page (Payments also carries booking-policy
 * groups that belong elsewhere).
 */
export const SALES_SECTIONS: readonly { page: string; groups?: readonly string[] }[] = [
  { page: "invoices" },
  { page: "tax" },
  { page: "currency" },
  { page: "payments", groups: ["methods"] },
  { page: "refunds" },
  { page: "documents" },
  { page: "financeEmails" },
];

/** Where a framework page lives in the console (search deep links). */
export const settingsRouteOf = (page: string): string =>
  SALES_SECTIONS.some((s) => s.page === page && !s.groups)
    ? "sales-billing"
    : (PAGE_ROUTES[page] ?? page);

/** Framework pages whose console route isn't their page id. */
const PAGE_ROUTES: Readonly<Record<string, string>> = { frontDesk: "front-desk" };
