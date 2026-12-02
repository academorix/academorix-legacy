import type { SiteLocale } from "@academorix/domain";

/*
 * What a website form says about its bot check (ACA-1059; ADR 0021 amendment 2026-11-26). The
 * academy chooses the check in the setting `sites.forms.botCheck`: `first-party` (the default; our
 * own honeypot, signed challenge and proof of work, no third party sees anything) or `turnstile` (an
 * opt-in residency exception: Cloudflare Turnstile on form pages only, and this notice names
 * Cloudflare). The check itself is `services/platform/forms/src/modules/forms/functions/bot-check.function.ts`; the form page's policy
 * is `formPageContentSecurityPolicy` in `security-headers.mjs`.
 */

export type SiteBotCheck = "first-party" | "turnstile";

/** The setting's value as a mode; anything unknown is the residency-safe default. */
export const siteBotCheck = (value: unknown): SiteBotCheck =>
  value === "turnstile" ? "turnstile" : "first-party";

export interface BotCheckLabels {
  /** The notice above the send button for each mode. */
  notice: Record<SiteBotCheck, string>;
  /** The hidden honeypot field's label (screen readers are told to skip it). */
  honeypot: string;
  /** Said while the browser works on the check. */
  checking: string;
  /** Said when the server refused the check. */
  failed: string;
}

/** The languages the bot-check words are written in; every other language reads English. */
type BotCheckLocale = "en" | "ar" | "ru";

const written = (locale: SiteLocale): locale is BotCheckLocale =>
  locale === "en" || locale === "ar" || locale === "ru";

const BOT_CHECK_WORDS: Record<BotCheckLocale, BotCheckLabels> = {
  en: {
    notice: {
      "first-party":
        "Before sending, your browser does a short security check on this website. None of your details leave the academy’s site for it.",
      turnstile:
        "A security check by Cloudflare runs on this form. To tell people from bots, Cloudflare receives your IP address and browser details on its global network.",
    },
    honeypot: "Leave this empty",
    checking: "Checking your browser…",
    failed: "The security check did not pass. Reload the page and try again.",
  },
  ar: {
    notice: {
      "first-party":
        "قبل الإرسال، يُجري متصفحك فحص أمان قصيرًا على هذا الموقع، ولا تغادر أيٌّ من بياناتك موقع الأكاديمية لأجله.",
      turnstile:
        "يُجري Cloudflare فحص أمان على هذا النموذج. وللتمييز بين الأشخاص والبرامج الآلية، يتلقى Cloudflare عنوان IP الخاص بك وبيانات متصفحك على شبكته العالمية.",
    },
    honeypot: "اترك هذا الحقل فارغًا",
    checking: "جارٍ فحص متصفحك…",
    failed: "لم ينجح فحص الأمان. أعد تحميل الصفحة وحاول مرة أخرى.",
  },
  ru: {
    notice: {
      "first-party":
        "Перед отправкой ваш браузер проходит короткую проверку безопасности на этом сайте. Для неё ваши данные не покидают сайт академии.",
      turnstile:
        "Эту форму проверяет Cloudflare. Чтобы отличить людей от ботов, Cloudflare получает ваш IP-адрес и сведения о браузере в своей глобальной сети.",
    },
    honeypot: "Оставьте это поле пустым",
    checking: "Проверяем браузер…",
    failed: "Проверка безопасности не пройдена. Обновите страницу и попробуйте ещё раз.",
  },
};

/**
 * The bot-check words in `locale`: the language's own where they are written (English, Arabic,
 * Russian), else English. The retired classic labels file (`src/functions/labels.function.ts`,
 * formerly `lib/labels.ts`; ACA-1122) used to give the same fallback through its `classicTable`.
 */
export const botCheckLabels = (locale: SiteLocale): BotCheckLabels =>
  written(locale) ? BOT_CHECK_WORDS[locale] : BOT_CHECK_WORDS.en;
