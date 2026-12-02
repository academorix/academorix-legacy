// The in-app help panel links to `<helpCentreUrl>/<lang>/articles/<id>` for the article ids in
// services/platform/support/src/modules/support/functions/help-articles.function.ts (console + mobile "Help"). Each id lands on the
// article that answers it; next.config.mjs turns this into permanent redirects per language and
// scripts/__tests__/content.test.mjs checks every id there is mapped and every target exists.
export const ARTICLE_IDS = {
  "getting-started": "/start/choose-your-role/owner",
  "support-access": "/start/contact-support/support-access",
  "add-athletes": "/academorix/people/athletes",
  "athlete-status": "/academorix/people/athletes#suspend-reactivate-or-archive",
  "schedule-sessions": "/academorix/schedule/sessions",
  attendance: "/academorix/attendance/registers",
  invoices: "/pay/invoices/invoices",
  memberships: "/pay/memberships/memberships-and-pricing",
  "academy-settings": "/academorix/settings-and-roles/settings",
  roles: "/academorix/settings-and-roles/roles",
  "two-factor": "/start/sign-in/sign-in-and-security",
  "contact-support": "/start/contact-support/contact-support",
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
