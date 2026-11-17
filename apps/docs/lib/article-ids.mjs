// Academorix file contract:
// Purpose: The in-app help panel links to `<helpCentreUrl>/<lang>/articles/<id>` for the article ids in services/platform/support/help-articles.ts (console + mobile "Help").
// Boundary: what article-ids declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

// The in-app help panel links to `<helpCentreUrl>/<lang>/articles/<id>` for the article ids in
// services/platform/support/help-articles.ts (console + mobile "Help"). Each id lands on the
// article that answers it; next.config.mjs turns this into permanent redirects per language and
// scripts/content.test.mjs checks every id there is mapped and every target exists.
export const ARTICLE_IDS = {
  "getting-started": "/getting-started/owners",
  "support-access": "/troubleshooting/support-access",
  "add-athletes": "/people-and-families/athletes",
  "athlete-status": "/people-and-families/athletes#suspend-reactivate-or-archive",
  "schedule-sessions": "/schedule-and-attendance/sessions",
  attendance: "/schedule-and-attendance/registers",
  invoices: "/payments-and-invoices/invoices",
  memberships: "/payments-and-invoices/memberships-and-pricing",
  "academy-settings": "/academy-setup/settings",
  roles: "/getting-started/roles",
  "two-factor": "/getting-started/sign-in-and-security",
  "contact-support": "/troubleshooting/contact-support",
};

/** `next.config.mjs` redirects: `/<lang>/articles/<id>` (and `/articles/<id>`, in English). */
export function articleRedirects() {
  return Object.entries(ARTICLE_IDS).flatMap(([id, path]) =>
    [
      ["", "/en"],
      ["/en", "/en"],
      ["/ar", "/ar"],
      ["/ru", "/ru"],
    ].map(([from, to]) => ({
      source: `${from}/articles/${id}`,
      destination: `${to}${path}`,
      permanent: true,
    })),
  );
}
