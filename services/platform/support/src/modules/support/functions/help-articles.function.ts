/*
 * Route → help articles (criterion 6.2). Data only: article ids and titles map to Help Centre
 * pages (`<helpCentreUrl>/articles/<id>`); the articles themselves are authored on the Help
 * Centre (PENDING #89). The longest matching prefix wins; a route with no entry shows the Help
 * Centre search instead (6.6).
 */

export interface HelpArticleDef {
  id: string;
  title: { en: string; ar: string };
}

const a = (id: string, en: string, ar: string): HelpArticleDef => ({ id, title: { en, ar } });

export const HELP_ARTICLES: Readonly<Record<string, readonly HelpArticleDef[]>> = {
  "/": [
    a("getting-started", "Getting started with Academorix", "البدء مع أكاديموريكس"),
    a("support-access", "Letting support see your account", "السماح للدعم بالاطلاع على حسابك"),
  ],
  "/people/athletes": [
    a("add-athletes", "Adding and importing athletes", "إضافة الرياضيين واستيرادهم"),
    a("athlete-status", "Suspending, reactivating and archiving", "الإيقاف وإعادة التفعيل والأرشفة"),
  ],
  "/schedule": [
    a("schedule-sessions", "Scheduling sessions", "جدولة الحصص"),
    a("attendance", "Taking attendance", "تسجيل الحضور"),
  ],
  "/billing": [
    a("invoices", "Invoices and payments", "الفواتير والمدفوعات"),
    a("memberships", "Memberships and renewals", "العضويات والتجديد"),
  ],
  "/settings": [
    a("academy-settings", "Academy settings", "إعدادات الأكاديمية"),
    a("roles", "Roles and access", "الأدوار والصلاحيات"),
  ],
  "/settings/security": [a("two-factor", "Two-factor sign-in", "التحقق بخطوتين")],
  "/help": [
    a("support-access", "Letting support see your account", "السماح للدعم بالاطلاع على حسابك"),
    a("contact-support", "Contacting support", "التواصل مع الدعم"),
  ],
};

/** Articles for a route: the longest matching prefix ("/" only matches "/" itself). */
export function articlesFor(route: string): readonly HelpArticleDef[] {
  const path = (route.split("?")[0] ?? "/").replace(/\/+$/, "") || "/";
  if (path === "/") return HELP_ARTICLES["/"] ?? [];
  let best: string | null = null;
  for (const prefix of Object.keys(HELP_ARTICLES)) {
    if (prefix === "/") continue;
    if (
      (path === prefix || path.startsWith(`${prefix}/`)) &&
      (!best || prefix.length > best.length)
    )
      best = prefix;
  }
  return best ? (HELP_ARTICLES[best] ?? []) : [];
}
