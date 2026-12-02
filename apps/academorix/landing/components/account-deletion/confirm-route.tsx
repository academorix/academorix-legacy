/**
 * `/delete-account#token=…` (ACA-2952: the token in the fragment; an older `/delete-account/<token>`
 * gets one no-store redirect to it) — the page the website's deletion email opens (ACA-2557, Legal v2.2
 * T10: the web request pathway of /legal/delete-account). The visitor asked on the delete-account
 * page; identity mailed a single-use link to the account's own address. Nothing happens on opening
 * it (a mail scanner may open it first): the account is deleted only when the visitor presses
 * "Delete my account" (`confirm-form.tsx`, `POST /api/account-deletion/confirm`).
 *
 * The token is the credential: the page never resolves it on the server and shows no name or
 * address; its metadata is generic, `noindex`, with no Referer. Board PayLinkPage's shape: the plain
 * public shell, one 520 px column, the eyebrow and the title, then one notice per state.
 */
import { redirect } from "next/navigation";

import { Eyebrow, Title } from "@/src/components/land/kit/base";
import { PlainShell } from "@/src/components/land/shell/plain-shell";
import {
  DEFAULT_LOCALE,
  copyLocale,
  isLocale,
  localePath,
  type CopyLocale,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import type { Metadata } from "next";

import { ConfirmDeletion, type ConfirmDeletionLabels } from "./confirm-form";

interface DeleteAccountLabels {
  eyebrow: string;
  title: string;
  metaBody: string;
  form: ConfirmDeletionLabels;
}

const LABELS: Record<CopyLocale, DeleteAccountLabels> = {
  en: {
    eyebrow: "Your account",
    title: "Delete your account",
    metaBody: "Confirm the deletion of your Academorix account.",
    form: {
      intro:
        "Press the button to delete the Academorix account this link was sent for. Sign-in stops at once and you are signed out on every device. We erase your account data within 30 days.",
      kept: "Records an academy keeps, such as invoices, attendance and safeguarding records, stay with the academy.",
      confirm: "Delete my account",
      deleting: "Deleting your account",
      keep: "Keep my account",
      doneTitle: "Your account is being deleted.",
      doneBody:
        "You are signed out everywhere and can no longer sign in. We erase your account data within 30 days and email you when it is done.",
      ownerTitle: "Transfer ownership first.",
      ownerBody:
        "You own an academy, so your account can't be deleted yet. Make another person the owner in the console, then ask again.",
      operatorTitle: "Sign in to delete this account.",
      operatorBody:
        "This account needs a second sign-in step. Sign in with your authenticator or passkey, then delete it from Sign-in and security.",
      goneTitle: "This link is no longer valid.",
      goneBody:
        "It may have been used, expired after 60 minutes or been replaced by a newer link. Ask for a new one on the delete-account page.",
      limitedTitle: "Too many attempts.",
      limitedBody: "Wait a few minutes, then try again.",
      errorTitle: "We couldn't delete the account.",
      errorBody: "Check your connection and try again.",
      newLink: "Ask for a new link",
      retry: "Try again",
    },
  },
  ar: {
    eyebrow: "حسابك",
    title: "حذف حسابك",
    metaBody: "أكّد حذف حسابك في Academorix.",
    form: {
      intro:
        "اضغط على الزر لحذف حساب Academorix الذي أُرسل إليه هذا الرابط. يتوقف تسجيل الدخول فوراً ويُسجَّل خروجك من جميع الأجهزة، ونمحو بيانات حسابك خلال 30 يوماً.",
      kept: "تبقى السجلات التي تحتفظ بها الأكاديمية، مثل الفواتير والحضور وسجلات حماية الأطفال، لدى الأكاديمية.",
      confirm: "احذف حسابي",
      deleting: "جارٍ حذف حسابك",
      keep: "أبقِ حسابي",
      doneTitle: "يجري حذف حسابك.",
      doneBody:
        "سُجّل خروجك من كل مكان، ولم يعد بإمكانك تسجيل الدخول. نمحو بيانات حسابك خلال 30 يوماً ونراسلك بالبريد الإلكتروني عند الانتهاء.",
      ownerTitle: "انقل الملكية أولاً.",
      ownerBody:
        "أنت مالك أكاديمية، لذا لا يمكن حذف حسابك بعد. اجعل شخصاً آخر مالكاً من لوحة التحكم، ثم اطلب الحذف مرة أخرى.",
      operatorTitle: "سجّل الدخول لحذف هذا الحساب.",
      operatorBody:
        "يحتاج هذا الحساب إلى خطوة تسجيل دخول ثانية. سجّل الدخول بتطبيق المصادقة أو مفتاح المرور، ثم احذفه من صفحة تسجيل الدخول والأمان.",
      goneTitle: "لم يعد هذا الرابط صالحاً.",
      goneBody:
        "ربما استُخدم، أو انتهت صلاحيته بعد 60 دقيقة، أو استُبدل برابط أحدث. اطلب رابطاً جديداً من صفحة حذف الحساب.",
      limitedTitle: "محاولات كثيرة جداً.",
      limitedBody: "انتظر بضع دقائق، ثم حاول مرة أخرى.",
      errorTitle: "تعذّر حذف الحساب.",
      errorBody: "تحقّق من اتصالك بالإنترنت وحاول مرة أخرى.",
      newLink: "اطلب رابطاً جديداً",
      retry: "حاول مرة أخرى",
    },
  },
  ru: {
    eyebrow: "Ваш аккаунт",
    title: "Удаление аккаунта",
    metaBody: "Подтвердите удаление аккаунта Academorix.",
    form: {
      intro:
        "Нажмите кнопку, чтобы удалить аккаунт Academorix, для которого отправлена эта ссылка. Вход сразу прекращается, и вы выходите на всех устройствах. Данные аккаунта мы удаляем в течение 30 дней.",
      kept: "Записи, которые хранит академия, например счета, посещаемость и записи о защите детей, остаются у академии.",
      confirm: "Удалить мой аккаунт",
      deleting: "Удаляем аккаунт",
      keep: "Оставить аккаунт",
      doneTitle: "Аккаунт удаляется.",
      doneBody:
        "Вы вышли на всех устройствах и больше не сможете войти. Данные аккаунта мы удалим в течение 30 дней и сообщим вам по электронной почте, когда всё будет готово.",
      ownerTitle: "Сначала передайте права владельца.",
      ownerBody:
        "Вы владелец академии, поэтому аккаунт пока нельзя удалить. Назначьте владельцем другого человека в консоли, затем отправьте запрос снова.",
      operatorTitle: "Войдите, чтобы удалить этот аккаунт.",
      operatorBody:
        "Для этого аккаунта нужен второй шаг входа. Войдите с приложением-аутентификатором или ключом доступа, затем удалите аккаунт в разделе «Вход и безопасность».",
      goneTitle: "Эта ссылка больше не действует.",
      goneBody:
        "Возможно, ею уже воспользовались, срок её действия (60 минут) истёк или её заменила более новая ссылка. Запросите новую на странице удаления аккаунта.",
      limitedTitle: "Слишком много попыток.",
      limitedBody: "Подождите несколько минут и попробуйте снова.",
      errorTitle: "Не удалось удалить аккаунт.",
      errorBody: "Проверьте подключение к интернету и попробуйте снова.",
      newLink: "Запросить новую ссылку",
      retry: "Повторить",
    },
  },
};

type Params = { params: Promise<{ locale: string; token?: string }> };

const localeOf = (raw: string): Locale => (isLocale(raw) ? raw : DEFAULT_LOCALE);

export function deleteAccountRoute() {
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const labels = LABELS[copyLocale(localeOf((await params).locale))];
      return {
        title: labels.title,
        description: labels.metaBody,
        robots: { index: false, follow: false },
        referrer: "no-referrer",
      };
    },
    async Page({ params }: Params) {
      const { locale: raw, token } = await params;
      const locale = localeOf(raw);
      // ACA-2952: an older link's token in the path: ONE redirect to the fragment form (the route's
      // headers make it no-store, no-referrer; next.config.mjs). Nothing logs it.
      if (token)
        redirect(
          `${localePath("/delete-account", locale)}#${new URLSearchParams({ token }).toString()}`,
        );
      const labels = LABELS[copyLocale(locale)];
      return (
        <section aria-labelledby="delete-account-title" className="pay">
          <PlainShell />
          <div className="pay-col">
            <div className="pay-head">
              <Eyebrow>{labels.eyebrow}</Eyebrow>
              <Title as="h1" className="pay-t" id="delete-account-title" size="h1">
                {labels.title}
              </Title>
            </div>
            <ConfirmDeletion
              home={localePath("/", locale)}
              labels={labels.form}
              requestPage={localePath("/legal/delete-account#request", locale)}
              token={null}
            />
          </div>
        </section>
      );
    },
  };
}
