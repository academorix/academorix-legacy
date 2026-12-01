import type { ShareKind } from "@academorix/api";

import type { CopyLocale } from "@/src/functions/i18n/locale.function";

/**
 * Chrome of the public share page (`/s/<token>`) and its card, per locale. The achievement's
 * own words arrive in the snapshot, written by the server in the sharer's language; these are
 * only the frame around them.
 *
 * Open: these belong in Sanity (`siteSettings.labels.share`) like every other landing string —
 * kept here while the site-settings schema is being edited elsewhere.
 */
export interface ShareLabels {
  kind: Record<ShareKind, string>;
  /** Eyebrow of an expired / revoked / unknown link. */
  unavailableEyebrow: string;
  unavailableTitle: string;
  unavailableBody: string;
  /** Under the card: why the name is short and there's no photo. */
  privacyNote: string;
  sharedWith: string;
  learnMore: string;
  getTheApp: string;
  /** `{date}`. */
  achievedOn: string;
  /** Meta description of a share page: `{headline}`. */
  description: string;
}

export const SHARE_LABELS: Record<CopyLocale, ShareLabels> = {
  en: {
    kind: {
      card: "Player card",
      award: "Award",
      goal: "Goal achieved",
      match: "Match result",
    },
    unavailableEyebrow: "Shared from Academorix",
    unavailableTitle: "This link has expired",
    unavailableBody:
      "Share links stop working after a while, or when the family turns them off. Ask whoever sent it for a new one.",
    privacyNote:
      "Shared by the athlete's family or academy. Young athletes are shown by first name and initial only — never a photo or a place.",
    sharedWith: "Shared with Academorix",
    learnMore: "Learn about Academorix",
    getTheApp: "Get the app",
    achievedOn: "{date}",
    description: "{headline} — shared from the Academorix app.",
  },
  ar: {
    kind: {
      card: "بطاقة اللاعب",
      award: "جائزة",
      goal: "هدف تحقق",
      match: "نتيجة مباراة",
    },
    unavailableEyebrow: "تمت المشاركة من أكاديموريكس",
    unavailableTitle: "انتهت صلاحية هذا الرابط",
    unavailableBody:
      "تتوقف روابط المشاركة عن العمل بعد مدة، أو عندما تلغيها العائلة. اطلب رابطًا جديدًا ممن أرسله إليك.",
    privacyNote:
      "شاركته عائلة الرياضي أو أكاديميته. نعرض الرياضيين الصغار بالاسم الأول والحرف الأول من اسم العائلة فقط — دون صورة أو مكان.",
    sharedWith: "تمت المشاركة عبر أكاديموريكس",
    learnMore: "تعرّف على أكاديموريكس",
    getTheApp: "حمّل التطبيق",
    achievedOn: "{date}",
    description: "{headline} — تمت مشاركته من تطبيق أكاديموريكس.",
  },
  ru: {
    kind: {
      card: "Карточка игрока",
      award: "Награда",
      goal: "Цель достигнута",
      match: "Результат матча",
    },
    unavailableEyebrow: "Отправлено из Academorix",
    unavailableTitle: "Срок действия ссылки истёк",
    unavailableBody:
      "Ссылки перестают работать через некоторое время или когда семья их отключает. Попросите отправителя прислать новую.",
    privacyNote:
      "Публикует семья спортсмена или академия. Юных спортсменов мы показываем только по имени и первой букве фамилии — без фото и без указания места.",
    sharedWith: "Отправлено через Academorix",
    learnMore: "Узнать об Academorix",
    getTheApp: "Скачать приложение",
    achievedOn: "{date}",
    description: "{headline} — отправлено из приложения Academorix.",
  },
};
