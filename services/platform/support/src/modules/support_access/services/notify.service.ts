// Academorix file contract:
// Purpose: Sends the grantor their notice (email and in-app) on every create, enter, revoke and expiry of a grant, best effort and deduplicated.
// Boundary: what notify.service declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { emailLocale, type EmailLocale } from "@academorix/emails";
import { warn } from "encore.dev/log";
import { identity, notifications } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import type { AnyGrant } from "../../support/services/store.service";

/*
 * Notices to the Grantor (criterion 2.6): every create, enter, revoke and expiry, by email and
 * in-app, with the event, the time and — for "entered" — the operator's display name. One per
 * event: the dedupe / idempotency keys are the grant id + event (+ session for "entered").
 *
 * Best effort: a notification failure is logged (no address, no body) and never undoes the grant
 * change it reports. The in-app notice needs an academy (the grant's, or for an account grant the
 * academy it was granted from); without one the email alone is sent.
 */

export type GrantEvent = "created" | "entered" | "revoked" | "expired";

/** The grantor's notice per language, all fifteen (LANG-L04: the twelve beyond en / ar / ru stay Beta until read). */
const COPY: Record<
  EmailLocale,
  Record<GrantEvent, (op: string | null, at: string) => { title: string; body: string }>
> = {
  en: {
    created: (_o, at) => ({
      title: "Support access granted",
      body: `You gave Academorix support access until ${at}. You can revoke it at any time from Help & support.`,
    }),
    entered: (op, at) => ({
      title: "Support is looking at your account",
      body: `${op ?? "An Academorix support agent"} started a support session at ${at}. Every action is recorded.`,
    }),
    revoked: (_o, at) => ({
      title: "Support access revoked",
      body: `Support access ended at ${at}. Any open support session was closed.`,
    }),
    expired: (_o, at) => ({
      title: "Support access expired",
      body: `Support access ended at ${at}, as planned. Any open support session was closed.`,
    }),
  },
  ar: {
    created: (_o, at) => ({
      title: "تم منح صلاحية الدعم",
      body: `منحت فريق دعم أكاديموريكس صلاحية الوصول حتى ${at}. يمكنك إلغاؤها في أي وقت من المساعدة والدعم.`,
    }),
    entered: (op, at) => ({
      title: "فريق الدعم يطّلع على حسابك",
      body: `بدأ ${op ?? "أحد موظفي دعم أكاديموريكس"} جلسة دعم في ${at}. يتم تسجيل كل إجراء.`,
    }),
    revoked: (_o, at) => ({
      title: "تم إلغاء صلاحية الدعم",
      body: `انتهت صلاحية الدعم في ${at}. وأُغلقت أي جلسة دعم مفتوحة.`,
    }),
    expired: (_o, at) => ({
      title: "انتهت صلاحية الدعم",
      body: `انتهت صلاحية الدعم في ${at} كما هو مخطط. وأُغلقت أي جلسة دعم مفتوحة.`,
    }),
  },
  ru: {
    created: (_o, at) => ({
      title: "Доступ службы поддержки предоставлен",
      body: `Вы предоставили службе поддержки Academorix доступ до ${at}. Вы можете отозвать его в любое время в разделе «Помощь и поддержка».`,
    }),
    entered: (op, at) => ({
      title: "Служба поддержки просматривает ваш аккаунт",
      body: `${op ?? "Агент службы поддержки Academorix"} начал сеанс поддержки в ${at}. Все действия записываются.`,
    }),
    revoked: (_o, at) => ({
      title: "Доступ службы поддержки отозван",
      body: `Доступ службы поддержки закончился в ${at}. Все открытые сеансы поддержки были закрыты.`,
    }),
    expired: (_o, at) => ({
      title: "Доступ службы поддержки истёк",
      body: `Доступ службы поддержки закончился в ${at} по расписанию. Все открытые сеансы поддержки были закрыты.`,
    }),
  },
  hi: {
    created: (_o, at) => ({
      title: "सहायता पहुँच दी गई",
      body: `आपने Academorix सहायता टीम को ${at} तक पहुँच दी है। आप इसे कभी भी सहायता और समर्थन से वापस ले सकते हैं।`,
    }),
    entered: (op, at) => ({
      title: "सहायता टीम आपका खाता देख रही है",
      body: `${op ?? "Academorix का एक सहायता एजेंट"} ने ${at} पर सहायता सत्र शुरू किया। हर कार्रवाई दर्ज की जाती है।`,
    }),
    revoked: (_o, at) => ({
      title: "सहायता पहुँच वापस ली गई",
      body: `सहायता पहुँच ${at} पर समाप्त हुई। कोई भी खुला सहायता सत्र बंद कर दिया गया।`,
    }),
    expired: (_o, at) => ({
      title: "सहायता पहुँच की अवधि समाप्त",
      body: `सहायता पहुँच योजना के अनुसार ${at} पर समाप्त हुई। कोई भी खुला सहायता सत्र बंद कर दिया गया।`,
    }),
  },
  ur: {
    created: (_o, at) => ({
      title: "سپورٹ رسائی دے دی گئی",
      body: `آپ نے Academorix سپورٹ کو ${at} تک رسائی دی ہے۔ آپ اسے کسی بھی وقت مدد اور سپورٹ سے واپس لے سکتے ہیں۔`,
    }),
    entered: (op, at) => ({
      title: "سپورٹ ٹیم آپ کا اکاؤنٹ دیکھ رہی ہے",
      body: `${op ?? "Academorix کے ایک سپورٹ ایجنٹ"} نے ${at} پر سپورٹ سیشن شروع کیا۔ ہر کارروائی ریکارڈ کی جاتی ہے۔`,
    }),
    revoked: (_o, at) => ({
      title: "سپورٹ رسائی واپس لے لی گئی",
      body: `سپورٹ رسائی ${at} پر ختم ہو گئی۔ کوئی بھی کھلا سپورٹ سیشن بند کر دیا گیا۔`,
    }),
    expired: (_o, at) => ({
      title: "سپورٹ رسائی کی مدت ختم",
      body: `سپورٹ رسائی طے شدہ طور پر ${at} پر ختم ہو گئی۔ کوئی بھی کھلا سپورٹ سیشن بند کر دیا گیا۔`,
    }),
  },
  bn: {
    created: (_o, at) => ({
      title: "সাপোর্ট অ্যাক্সেস দেওয়া হয়েছে",
      body: `আপনি ${at} পর্যন্ত Academorix সাপোর্টকে অ্যাক্সেস দিয়েছেন। সাহায্য ও সাপোর্ট থেকে যেকোনো সময় এটি প্রত্যাহার করতে পারেন।`,
    }),
    entered: (op, at) => ({
      title: "সাপোর্ট আপনার অ্যাকাউন্ট দেখছে",
      body: `${op ?? "Academorix-এর একজন সাপোর্ট এজেন্ট"} ${at}-এ একটি সাপোর্ট সেশন শুরু করেছেন। প্রতিটি কাজ রেকর্ড করা হয়।`,
    }),
    revoked: (_o, at) => ({
      title: "সাপোর্ট অ্যাক্সেস প্রত্যাহার করা হয়েছে",
      body: `সাপোর্ট অ্যাক্সেস ${at}-এ শেষ হয়েছে। খোলা সব সাপোর্ট সেশন বন্ধ করা হয়েছে।`,
    }),
    expired: (_o, at) => ({
      title: "সাপোর্ট অ্যাক্সেসের মেয়াদ শেষ",
      body: `পরিকল্পনা অনুযায়ী সাপোর্ট অ্যাক্সেস ${at}-এ শেষ হয়েছে। খোলা সব সাপোর্ট সেশন বন্ধ করা হয়েছে।`,
    }),
  },
  ml: {
    created: (_o, at) => ({
      title: "സപ്പോർട്ട് ആക്സസ് നൽകി",
      body: `${at} വരെ Academorix സപ്പോർട്ടിന് നിങ്ങൾ ആക്സസ് നൽകി. സഹായവും പിന്തുണയും എന്നതിൽ നിന്ന് എപ്പോൾ വേണമെങ്കിലും ഇത് പിൻവലിക്കാം.`,
    }),
    entered: (op, at) => ({
      title: "സപ്പോർട്ട് നിങ്ങളുടെ അക്കൗണ്ട് പരിശോധിക്കുന്നു",
      body: `${op ?? "ഒരു Academorix സപ്പോർട്ട് ഏജന്റ്"} ${at}-ന് ഒരു സപ്പോർട്ട് സെഷൻ ആരംഭിച്ചു. ഓരോ പ്രവർത്തനവും രേഖപ്പെടുത്തുന്നു.`,
    }),
    revoked: (_o, at) => ({
      title: "സപ്പോർട്ട് ആക്സസ് പിൻവലിച്ചു",
      body: `സപ്പോർട്ട് ആക്സസ് ${at}-ന് അവസാനിച്ചു. തുറന്നിരുന്ന സപ്പോർട്ട് സെഷനുകൾ അടച്ചു.`,
    }),
    expired: (_o, at) => ({
      title: "സപ്പോർട്ട് ആക്സസ് കാലഹരണപ്പെട്ടു",
      body: `നിശ്ചയിച്ചതുപോലെ സപ്പോർട്ട് ആക്സസ് ${at}-ന് അവസാനിച്ചു. തുറന്നിരുന്ന സപ്പോർട്ട് സെഷനുകൾ അടച്ചു.`,
    }),
  },
  fil: {
    created: (_o, at) => ({
      title: "Naibigay ang support access",
      body: `Binigyan mo ng access ang Academorix support hanggang ${at}. Puwede mo itong bawiin anumang oras sa Help & support.`,
    }),
    entered: (op, at) => ({
      title: "Tinitingnan ng support ang iyong account",
      body: `Nagsimula ng support session noong ${at} ang ${op ?? "isang Academorix support agent"}. Itinatala ang bawat aksyon.`,
    }),
    revoked: (_o, at) => ({
      title: "Binawi ang support access",
      body: `Natapos ang support access noong ${at}. Isinara ang anumang bukas na support session.`,
    }),
    expired: (_o, at) => ({
      title: "Nag-expire ang support access",
      body: `Natapos ang support access noong ${at}, ayon sa plano. Isinara ang anumang bukas na support session.`,
    }),
  },
  fa: {
    created: (_o, at) => ({
      title: "دسترسی پشتیبانی داده شد",
      body: `شما تا ${at} به پشتیبانی Academorix دسترسی دادید. هر زمان بخواهید می‌توانید آن را از «راهنما و پشتیبانی» لغو کنید.`,
    }),
    entered: (op, at) => ({
      title: "پشتیبانی در حال بررسی حساب شماست",
      body: `${op ?? "یکی از کارشناسان پشتیبانی Academorix"} در ${at} یک جلسهٔ پشتیبانی را آغاز کرد. همهٔ اقدام‌ها ثبت می‌شوند.`,
    }),
    revoked: (_o, at) => ({
      title: "دسترسی پشتیبانی لغو شد",
      body: `دسترسی پشتیبانی در ${at} پایان یافت. هر جلسهٔ پشتیبانی باز بسته شد.`,
    }),
    expired: (_o, at) => ({
      title: "دسترسی پشتیبانی منقضی شد",
      body: `دسترسی پشتیبانی طبق برنامه در ${at} پایان یافت. هر جلسهٔ پشتیبانی باز بسته شد.`,
    }),
  },
  "zh-Hans": {
    created: (_o, at) => ({
      title: "已授予支持访问权限",
      body: `您已授予 Academorix 支持团队访问权限，有效期至 ${at}。您可以随时在“帮助与支持”中撤销。`,
    }),
    entered: (op, at) => ({
      title: "支持团队正在查看您的账户",
      body: `${op ?? "一位 Academorix 支持人员"}于 ${at} 开始了支持会话。所有操作都会被记录。`,
    }),
    revoked: (_o, at) => ({
      title: "支持访问权限已撤销",
      body: `支持访问权限已于 ${at} 结束。所有未结束的支持会话均已关闭。`,
    }),
    expired: (_o, at) => ({
      title: "支持访问权限已到期",
      body: `支持访问权限已按计划于 ${at} 结束。所有未结束的支持会话均已关闭。`,
    }),
  },
  fr: {
    created: (_o, at) => ({
      title: "Accès du support accordé",
      body: `Vous avez donné au support Academorix un accès jusqu'au ${at}. Vous pouvez le révoquer à tout moment depuis Aide et support.`,
    }),
    entered: (op, at) => ({
      title: "Le support consulte votre compte",
      body: `${op ?? "Un agent du support Academorix"} a ouvert une session de support le ${at}. Chaque action est enregistrée.`,
    }),
    revoked: (_o, at) => ({
      title: "Accès du support révoqué",
      body: `L'accès du support a pris fin le ${at}. Toute session de support ouverte a été fermée.`,
    }),
    expired: (_o, at) => ({
      title: "Accès du support expiré",
      body: `L'accès du support a pris fin le ${at}, comme prévu. Toute session de support ouverte a été fermée.`,
    }),
  },
  es: {
    created: (_o, at) => ({
      title: "Acceso de soporte concedido",
      body: `Ha dado acceso al soporte de Academorix hasta el ${at}. Puede revocarlo en cualquier momento desde Ayuda y soporte.`,
    }),
    entered: (op, at) => ({
      title: "El soporte está revisando su cuenta",
      body: `${op ?? "Un agente de soporte de Academorix"} inició una sesión de soporte el ${at}. Cada acción queda registrada.`,
    }),
    revoked: (_o, at) => ({
      title: "Acceso de soporte revocado",
      body: `El acceso de soporte terminó el ${at}. Se cerró cualquier sesión de soporte abierta.`,
    }),
    expired: (_o, at) => ({
      title: "Acceso de soporte vencido",
      body: `El acceso de soporte terminó el ${at}, según lo previsto. Se cerró cualquier sesión de soporte abierta.`,
    }),
  },
  "pt-BR": {
    created: (_o, at) => ({
      title: "Acesso do suporte concedido",
      body: `Você deu acesso ao suporte da Academorix até ${at}. Você pode revogá-lo a qualquer momento em Ajuda e suporte.`,
    }),
    entered: (op, at) => ({
      title: "O suporte está vendo sua conta",
      body: `${op ?? "Um agente de suporte da Academorix"} iniciou uma sessão de suporte em ${at}. Cada ação é registrada.`,
    }),
    revoked: (_o, at) => ({
      title: "Acesso do suporte revogado",
      body: `O acesso do suporte terminou em ${at}. Qualquer sessão de suporte aberta foi encerrada.`,
    }),
    expired: (_o, at) => ({
      title: "Acesso do suporte expirado",
      body: `O acesso do suporte terminou em ${at}, como previsto. Qualquer sessão de suporte aberta foi encerrada.`,
    }),
  },
  de: {
    created: (_o, at) => ({
      title: "Supportzugriff erteilt",
      body: `Sie haben dem Academorix-Support Zugriff bis ${at} gegeben. Sie können ihn jederzeit unter Hilfe & Support widerrufen.`,
    }),
    entered: (op, at) => ({
      title: "Der Support sieht sich Ihr Konto an",
      body: `${op ?? "Ein Academorix-Supportmitarbeiter"} hat um ${at} eine Supportsitzung gestartet. Jede Aktion wird protokolliert.`,
    }),
    revoked: (_o, at) => ({
      title: "Supportzugriff widerrufen",
      body: `Der Supportzugriff endete um ${at}. Offene Supportsitzungen wurden geschlossen.`,
    }),
    expired: (_o, at) => ({
      title: "Supportzugriff abgelaufen",
      body: `Der Supportzugriff endete wie geplant um ${at}. Offene Supportsitzungen wurden geschlossen.`,
    }),
  },
  tr: {
    created: (_o, at) => ({
      title: "Destek erişimi verildi",
      body: `Academorix desteğine ${at} tarihine kadar erişim verdiniz. Bunu istediğiniz zaman Yardım ve destek bölümünden geri alabilirsiniz.`,
    }),
    entered: (op, at) => ({
      title: "Destek ekibi hesabınıza bakıyor",
      body: `${op ?? "Bir Academorix destek temsilcisi"} ${at} tarihinde bir destek oturumu başlattı. Her işlem kaydedilir.`,
    }),
    revoked: (_o, at) => ({
      title: "Destek erişimi geri alındı",
      body: `Destek erişimi ${at} tarihinde sona erdi. Açık destek oturumları kapatıldı.`,
    }),
    expired: (_o, at) => ({
      title: "Destek erişiminin süresi doldu",
      body: `Destek erişimi planlandığı gibi ${at} tarihinde sona erdi. Açık destek oturumları kapatıldı.`,
    }),
  },
};

/** Exported for tests: the notice for one event. */
export function grantNotice(
  event: GrantEvent,
  locale: string | null,
  operatorName: string | null,
  at: Date,
): { title: string; body: string } {
  const lang = emailLocale(locale);
  const when = at.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  return COPY[lang][event](operatorName, when);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function notifyGrantor(
  g: AnyGrant,
  event: GrantEvent,
  opts: { operatorName?: string | null; sessionId?: string | null; at?: Date } = {},
): Promise<void> {
  const at = opts.at ?? new Date();
  const key = `support:${g.id}:${event}${opts.sessionId ? `:${opts.sessionId}` : ""}`;
  let locale: string | null = null;
  try {
    const { contacts } = await identity.supportContacts({ userIds: [g.grantorUserId] });
    const c = contacts[0];
    locale = c?.locale ?? null;
    if (c) {
      const n = grantNotice(event, locale, opts.operatorName ?? null, at);
      await notifications.sendTransactionalEmail({
        to: c.email,
        subject: n.title,
        html: `<p>${escapeHtml(n.body)}</p>`,
        text: n.body,
        idempotencyKey: key,
      });
    }
  } catch (e) {
    warn("support: grant email not sent", {
      event,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (!g.tenantId) return;
  try {
    const n = grantNotice(event, locale, opts.operatorName ?? null, at);
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "account",
            kind: "support_access",
            dedupeKey: key,
            recipientUserId: g.grantorUserId,
            athleteId: null,
            title: n.title,
            body: n.body,
            data: { grantId: g.id, event },
          },
        ],
      },
      { authData: authAs({ tenantID: g.tenantId, name: "Academorix support" }) },
    );
  } catch (e) {
    warn("support: grant in-app notice not delivered", {
      event,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
