/*
 * Route → help articles (criterion 6.2). Data only: article ids and titles map to Help Centre
 * pages (`<helpCentreUrl>/articles/<id>`); the articles themselves are authored on the Help
 * Centre (PENDING #89). The longest matching prefix wins; a route with no entry shows the Help
 * Centre search instead (6.6).
 */

export interface HelpArticleDef {
  id: string;
  title: { en: string; ar: string; ru: string };
}

const a = (id: string, en: string, ar: string, ru: string): HelpArticleDef => ({
  id,
  title: { en, ar, ru },
});

export const HELP_ARTICLES: Readonly<Record<string, readonly HelpArticleDef[]>> = {
  "/": [
    a(
      "getting-started",
      "Getting started with Academorix",
      "البدء مع Academorix",
      "Начало работы с Academorix",
    ),
    a(
      "support-access",
      "Letting support see your account",
      "السماح للدعم بالاطلاع على حسابك",
      "Как дать поддержке доступ к вашему аккаунту",
    ),
  ],
  "/people/athletes": [
    a(
      "add-athletes",
      "Adding and importing athletes",
      "إضافة الرياضيين واستيرادهم",
      "Добавление и импорт спортсменов",
    ),
    a(
      "athlete-status",
      "Suspending, reactivating and archiving",
      "الإيقاف وإعادة التفعيل والأرشفة",
      "Приостановка, возобновление и архивирование",
    ),
  ],
  "/schedule": [
    a("schedule-sessions", "Scheduling sessions", "جدولة الحصص", "Планирование занятий"),
    a("attendance", "Taking attendance", "تسجيل الحضور", "Отметка посещаемости"),
  ],
  "/billing": [
    a("invoices", "Invoices and payments", "الفواتير والمدفوعات", "Счета и платежи"),
    a("memberships", "Memberships and renewals", "العضويات والتجديد", "Абонементы и продления"),
  ],
  "/settings": [
    a("academy-settings", "Academy settings", "إعدادات الأكاديمية", "Настройки академии"),
    a("roles", "Roles and access", "الأدوار والصلاحيات", "Роли и доступ"),
  ],
  "/settings/security": [
    a("two-factor", "Two-factor sign-in", "التحقق بخطوتين", "Двухфакторный вход"),
  ],
  "/help": [
    a(
      "support-access",
      "Letting support see your account",
      "السماح للدعم بالاطلاع على حسابك",
      "Как дать поддержке доступ к вашему аккаунту",
    ),
    a("contact-support", "Contacting support", "التواصل مع الدعم", "Обращение в поддержку"),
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
